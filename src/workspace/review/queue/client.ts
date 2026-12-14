// The review queue client. Every caller (the board's Commands, `npm run review:queue`, and the tests) sends an operation
// and gets its answer decoded with the operation's schema (`OperationResult` in protocol.ts).
import { Context, Effect, Layer, Schema } from 'effect';
import { Commit, OperationResult, queuePath, reviewCommitMeta, type Operation } from './protocol.ts';

/** The queue refused an operation, could not be reached, or answered with data that does not decode. */
export class QueueRequestError extends Schema.TaggedError<QueueRequestError, { readonly brand: unique symbol }>()('QueueRequestError', {
  message: Schema.String,
}) {}

const unavailable = 'The local queue is unavailable.';

/** Sends one operation and decodes the answer. It rejects with the queue's own message, for example "The batch is queued." */
export async function sendQueueOperation<O extends Operation>(base: string, operation: O, signal?: AbortSignal): Promise<OperationResult<O['type']>> {
  const response = await fetch(new URL(queuePath, base), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-review-queue': '1' },
    body: JSON.stringify(operation),
    signal: signal ?? null,
    redirect: 'error',
    cache: 'no-store',
  });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : unavailable);
  const schema: Schema.Decoder<unknown> = OperationResult[operation.type];
  try {
    return Schema.decodeUnknownSync(schema)(result) as OperationResult<O['type']>;
  } catch (error) {
    throw new Error(`The queue answer to ${operation.type} does not match its schema: ${error instanceof Error ? error.message : error}`);
  }
}

/**
 * The review queue as an Effect service. The board's Commands require it, so a test can provide a fake queue
 * (`ReviewQueue.of`) instead of the development server.
 */
export class ReviewQueue extends Context.Service<ReviewQueue, {
  send<O extends Operation>(operation: O): Effect.Effect<OperationResult<O['type']>, QueueRequestError>;
}>()('everest/review/ReviewQueue') {
  /** The queue of the development server at `base`, for example `window.location.origin`. */
  static layer(base: string) {
    return Layer.succeed(ReviewQueue, ReviewQueue.of({
      send: operation => Effect.tryPromise({
        try: signal => sendQueueOperation(base, operation, signal),
        catch: error => new QueueRequestError({ message: error instanceof Error ? error.message : unavailable }),
      }),
    }));
  }
}

export function readReviewCommit(doc: Document): string | null {
  const value = doc.querySelector<HTMLMetaElement>('meta[name="' + reviewCommitMeta + '"]')?.content;
  return Schema.is(Commit)(value) ? value : null;
}
