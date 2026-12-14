// @vitest-environment happy-dom
import { expect, it } from '@effect/vitest';
import { BrowserHost, Html } from 'effect/ui/html';
import { Context, Effect, Schema } from 'effect';

const Label = Context.Service<{ readonly text: string }>('TestLabel');

const TestHeading = Html.component({
  name: 'TestHeading',
  props: Schema.Struct({ text: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  view: (h) => h.h1(h.props.text),
});

it.effect('renders props provided by an Effect service and removes the view on disposal', () =>
  Effect.gen(function* () {
    const container = document.createElement('div');
    document.body.append(container);
    yield* Effect.scoped(Effect.gen(function* () {
      yield* BrowserHost.mountEffect(TestHeading, Label, container).pipe(
        Effect.provideService(Label, { text: 'Effect UI' }),
      );
      expect(container.querySelector('h1')?.textContent).toBe('Effect UI');
    }));
    expect(container.children).toHaveLength(0);
    container.remove();
  }));
