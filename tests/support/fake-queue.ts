// A fake review queue for Command tests. Each answer is a function of the operation: a value, or a string that the
// queue refuses with. The fake decodes each value with the operation's answer schema, as the real client does, so a
// wrong fixture fails in the test that uses it. `sent` records the operations in order.
import { Effect, Layer, Schema } from 'effect';
import { QueueRequestError, ReviewQueue } from '../../src/workspace/review/queue/client.ts';
import { OperationResult, type Operation } from '../../src/workspace/review/queue/protocol.ts';

type Answers = {
  [T in Operation['type']]?: (operation: Extract<Operation, { type: T }>) => OperationResult<T> | string;
};

export function fakeQueue(answers: Answers) {
  const sent: Operation[] = [];
  const layer = Layer.succeed(ReviewQueue, ReviewQueue.of({
    send: <O extends Operation>(operation: O) => Effect.suspend(() => {
      sent.push(operation);
      const answer = answers[operation.type] as ((operation: O) => unknown) | undefined;
      const result = answer ? answer(operation) : `The fake queue has no answer to ${operation.type}.`;
      if (typeof result === 'string') return Effect.fail(new QueueRequestError({ message: result }));
      const schema: Schema.Decoder<unknown> = OperationResult[operation.type];
      return Effect.succeed(Schema.decodeUnknownSync(schema)(result) as OperationResult<O['type']>);
    }),
  }));
  return { sent, layer, types: () => sent.map(operation => operation.type) };
}
