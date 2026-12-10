import { Command, Component, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';
import { Effect, Schema } from 'effect';
import { Monitor, Moon, Sun } from 'lucide';
import { icon } from './icon';

const modes = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const;
const Mode = Schema.Literals(['light', 'dark', 'system']);
const preference = '(prefers-color-scheme: dark)';
const storageKey = 'everest-theme';

export function savedTheme(): typeof Mode.Type {
  try {
    const value = localStorage.getItem(storageKey);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

const Message = UiSchema.TaggedEnum({
  Selected: { mode: Mode },
  SystemChanged: { dark: Schema.Boolean },
});

const apply = Command.make('ApplyTheme', { args: { mode: Mode, dark: Schema.Boolean } }, ({ mode, dark }) =>
  Effect.sync(() => {
    document.documentElement.dataset.theme = mode === 'dark' || (mode === 'system' && dark) ? 'dark' : 'light';
    document.documentElement.dataset.themeMode = mode;
    try { localStorage.setItem(storageKey, mode); } catch { /* Storage can be disabled. */ }
    return Component.noop;
  }),
);

export const ThemeSwitcher = Html.component({
  name: 'ThemeSwitcher',
  props: Schema.Struct({ mode: Mode }),
  model: Schema.Struct({ mode: Mode, dark: Schema.Boolean }),
  message: Message,
}).make({
  init: ({ props }) => ({ mode: props.mode, dark: false }),
  update: {
    Selected: ($, { mode }) => $.evolve({ mode }).run(apply.make({ mode, dark: $.model.dark })),
    SystemChanged: ($, { dark }) => $.evolve({ dark }).run(apply.make({ mode: $.model.mode, dark })),
  },
  subscriptions: () => [HtmlSubscription.onMediaQuery(preference, dark => Message.SystemChanged({ dark }))],
  view: (h, { mode }) => h.div.class('theme-switcher').attrs({ role: 'group', 'aria-label': 'Color mode' }).children(
    modes.map(item => h.button.attrs({
      type: 'button', title: item.label, 'aria-label': `${item.label} color mode`, 'aria-pressed': mode === item.value ? 'true' : 'false',
    }).on('click', Message.Selected({ mode: item.value })).children(icon(h, item.icon))),
  ),
});
