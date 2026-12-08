import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Schema } from 'effect';
import { findChange, interactionsOf, valuesFor, type Board, type Selected } from './board-state';
import { Message } from './board-message';
import { Interaction, interactionLabel, mediaOptions } from './change-set';
import { colorValue } from './controls/named-colors';
import { sharedColors } from './controls/theme-colors';
import { propertyGroups } from './properties';
import { selectorFor } from './selection';
import { textField } from './text-field';
import { variantChoice } from './variant-choice';

const EditMessage = UiSchema.TaggedEnum({ Input: { text: Schema.String }, Blur: {}, Reset: {} });
const EditEvent = UiSchema.TaggedEnum({ Committed: { value: Schema.String }, ResetRequested: {} });
const PropertyRow = Html.component({
  name: 'ReviewProperty',
  props: Schema.Struct({
    property: Schema.String, label: Schema.String, options: Schema.Array(Schema.String),
    before: Schema.String, value: Schema.String, changed: Schema.Boolean,
  }),
  model: Schema.NullOr(Schema.String),
  message: EditMessage,
  events: EditEvent,
}).make({
  init: () => null,
  update: {
    Input: ($, { text }) => text.trim()
      ? $.set(null).emit(EditEvent.Committed({ value: text }))
      : '',
    Blur: ($) => $.model === '' ? $.set(null).emit(EditEvent.ResetRequested()) : $.model,
    Reset: ($) => $.set(null).emit(EditEvent.ResetRequested()),
  },
  view: (h, draft) => {
    const { property, label, options, before, value, changed } = h.props;
    const list = options.length ? `review-options-${property}` : undefined;
    const field = `review-${property}`;
    return h.div.class(changed ? 'property changed' : 'property').children(
      h.label.attr('for', field).children(label, h.code.attr('aria-hidden', 'true').children(property)),
      h.input.id(field).attr('list', list).value(draft ?? value)
        .on('input', ({ value: text }) => EditMessage.Input({ text })).on('blur', EditMessage.Blur()),
      list && h.datalist.id(list).children(options.map(option => h.option.attr('value', option))),
      changed
        ? h.button.class('reset').attrs({ type: 'button', 'aria-label': `Reset ${label}`, title: `Reset to ${before}` })
          .on('click', EditMessage.Reset()).children('↺')
        : h.span,
    );
  },
});

// A one-line view of an encoded value. The full value is in the title and in the exported change.
function summary(value: unknown) {
  const text = JSON.stringify(value) ?? 'undefined';
  return text.length > 80 ? text.slice(0, 79) + '…' : text;
}

export function inspector(h: Html.H<Message>, model: Board, selected: Selected, variantName: string) {
  const { scope } = model;
  const { identity, routeId, viewport, source, state } = selected;
  const selectedSelector = selectorFor(identity, 'one');
  const colors = sharedColors(model).map(color => colorValue(color.name));
  return h.section.class('inspector').attr('aria-label', 'Inspector').children(
    h.nav.class('crumbs').attr('aria-label', 'Element path').children(
      selected.crumbs.map(crumb => h.button.key(crumb.selector).attrs({
        type: 'button', 'aria-current': crumb.selector === selectedSelector ? 'true' : undefined,
      }).on('click', Message.ChoseAncestor({ selector: crumb.selector })).children(crumb.label)),
    ),
    h.dl(
      h.div(h.dt('Variant'), h.dd(variantName)),
      h.div(h.dt('Route'), h.dd(routeId ?? '—')),
      h.div(h.dt('Viewport'), h.dd(`${viewport.width} × ${viewport.height}`)),
      h.div(h.dt('Component'), h.dd(source?.component ?? '—', source?.instancePath && h.code(source.instancePath))),
      h.div(h.dt('Shows in'), h.dd(selected.action?.label
        ?? (selected.context ? `${selected.context.tab} tab of ${selected.context.list} (no declared state)` : '—'))),
      h.div(h.dt('State'), h.dd(state
        ? [
          `Log entry #${state.seq}`,
          h.code.attr('title', JSON.stringify(state.model)).children('Model ', summary(state.model)),
          h.code.attr('title', JSON.stringify(state.props)).children('Props ', summary(state.props)),
        ]
        : '—')),
    ),
    h.section.class('scope').attr('aria-labelledby', 'scope-title').children(
      h.h3.id('scope-title').children('Scope'),
      h.p(h.span('Variant'), variantName, variantChoice({ h, model, selected })),
      identity.reviewKey ? h.fieldset(
        h.legend('Elements'),
        h.label(
          h.input.attrs({ type: 'radio', name: 'instances' }).checked(scope.instances === 'one')
            .on('change', Message.ScopeChanged({ scope: { ...scope, instances: 'one' } })),
          identity.path ? `This element in ${identity.reviewId} (${identity.reviewKey}) only` : `This ${identity.reviewId} (${identity.reviewKey}) only`,
        ),
        h.label(
          h.input.attrs({ type: 'radio', name: 'instances' }).checked(scope.instances === 'all')
            .on('change', Message.ScopeChanged({ scope: { ...scope, instances: 'all' } })),
          identity.path ? `The same element in every ${identity.reviewId} in ${variantName}` : `Every ${identity.reviewId} in ${variantName}`,
        ),
      ) : h.p(h.span('Elements'), 'This element only'),
      identity.reviewKey && scope.instances === 'all' && h.p(
        `${selected.matchingCount} matching ${selected.matchingCount === 1 ? 'element' : 'elements'} in this preview`,
      ),
      h.label('Widths', h.select.value(scope.media).on('change', ({ value }) =>
        Message.ScopeChanged({ scope: { ...scope, media: value } }),
      ).children(mediaOptions.map(option => h.option.attr('value', option.value).children(option.label)))),
      selected.states.length > 0 && h.label('State', h.select.value(scope.interaction).on('change', ({ value }) =>
        Message.ScopeChanged({ scope: { ...scope, interaction: Interaction.literals.find(state => state === value) ?? 'base' } }),
      ).children(interactionsOf(selected).map(state => h.option.attr('value', state).children(interactionLabel(state))))),
    ),
    textField({ h, model, selected }),
    propertyGroups.map(group => h.details.attr('open', '').children(
      h.summary(group.name),
      group.properties.map(property => {
        const change = findChange(model, selected, scope, property.name);
        const before = valuesFor(selected, scope).before[property.name];
        return PropertyRow(h, {
          key: `${selectorFor(identity, scope.instances)}|${scope.media}|${scope.interaction}|${property.name}`,
          props: { property: property.name, label: property.label, options: property.options ?? (/(^|-)color$/.test(property.name) ? colors : []),
            before, value: change?.style?.after ?? before, changed: Boolean(change) },
          onEmit: {
            Committed: ({ value }) => Message.PropertyChanged({ property: property.name, value }),
            ResetRequested: () => Message.StylesReset({ properties: [property.name] }),
          },
        });
      }),
    )),
    h.label.class('note').children('Note', h.textarea.attrs({
      rows: '3', placeholder: 'Describe a change that the properties above cannot express.',
    }).value(model.note).on('input', ({ value }) => Message.NoteEdited({ note: value }))),
    h.div.class('actions').children(
      h.button.attr('type', 'button').disabled(!model.note.trim()).on('click', Message.NoteSaved()).children('Save note'),
      h.button.attr('type', 'button').disabled(model.queueBusy || !model.queue).on('click', Message.RequestChange()).children('Request change'),
      h.button.attr('type', 'button').on('click', Message.ClearedSelection()).children('Clear selection'),
    ),
  );
}
