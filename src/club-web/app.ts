import { Component, Head, Router, UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';
import { Schema } from 'effect';
import { buttonClass, buttonLink, emptyState, loadingGrid } from '../ui/page';
import { clubRoute as routes } from './route-definitions';
import { siteFooter, SiteHeader } from './site-chrome';
import { CopySchema } from '../pages/copy';

const Book = Component.lazy('BookPage', () => import('../pages/book').then(module => module.BookPage));
const Directory = Component.lazy('DirectoryPage', () => import('../pages/members').then(module => module.DirectoryPage));
const Member = Component.lazy('MemberPage', () => import('../pages/members').then(module => module.MemberPage));
const Live = Component.lazy('LivePage', () => import('../pages/program').then(module => module.LivePage));
const Contribute = Component.lazy('ContributePage', () => import('../pages/program').then(module => module.ContributePage));
const Mission = Component.lazy('MissionPage', () => import('../pages/mission').then(module => module.MissionPage));
const PocketAtlas = Component.lazy('PocketAtlasHome', () => import('./variants/pocket-atlas/home').then(module => module.HomePage));
const FieldQuest = import.meta.env.DEV
  ? Component.lazy('FieldQuestHome', () => import('./variants/field-quest/home').then(module => module.HomePage))
  : null;
const VariantSwitcher = import.meta.env.DEV
  ? Component.lazy('VariantSwitcher', () => import('./variant-switcher.dev').then(module => module.VariantSwitcher))
  : null;

const main = Html.ref('ClubWebMain', 'main');
const focus = (preventScroll: boolean) => HtmlCommand.focus(main, () => Component.noop, { preventScroll });
const Message = UiSchema.TaggedEnum({
  Navigated: { route: routes },
  FocusMain: {},
});
export const ClubWeb = Html.component({
  name: 'ClubWeb',
  props: Schema.Struct({
    route: routes,
    design: Schema.Literals(['pocket-atlas', 'field-quest']),
    /** The shared pages' text with the variant's replacements. */
    copy: CopySchema,
    documentUrl: Schema.String,
    theme: Schema.Literals(['light', 'dark', 'system']),
  }),
  model: routes,
  message: Message,
}).make({
  init: ($) => $.set($.props.route).run(focus(true)),
  update: {
    Navigated: ($, { route }) => routes.printPath($.model) === routes.printPath(route)
      ? route
      : $.set(route).run(focus(true)),
    FocusMain: ($) => $.run(focus(false)),
  },
  subscriptions: ({ model }) => [Router.subscription(routes, model, route => Message.Navigated({ route }))],
  head: ({ model }) => model._tag === 'notFound' ? [Head.title('Page unavailable · Big Tech Club')] : [],
  view: (h, route) => {
    const { design, copy, documentUrl, theme } = h.props;
    const path = routes.printPath(route).replace(/^#/, '');
    const fallback = (result: { _tag: string }) => result._tag === 'Failure'
      ? h.p.attr('role', 'alert').children('The page could not be loaded. Reload this page to try again.')
      : loadingGrid(h, 'Loading page');
    const page = () => {
      switch (route._tag) {
        case 'home': return (design === 'field-quest' && FieldQuest ? FieldQuest : PocketAtlas)(h, { fallback });
        case 'book':
        case 'chapter':
        case 'landscape':
        case 'printEdition': return Book(h, { key: path, props: { route, copy }, fallback });
        case 'members': return Directory(h, { props: { route, copy }, fallback });
        case 'member': return Member(h, { key: path, props: { route, copy }, fallback });
        case 'live': return Live(h, { props: { copy }, fallback });
        case 'contribute': return Contribute(h, { props: { format: route.search.format ?? 'segment', copy }, fallback });
        case 'mission': return Mission(h, { props: { copy }, fallback });
        case 'notFound': return emptyState(h, 'not-found', 'This trail does not exist', 'Open the book or browse the member directory to continue.', [
          buttonLink(h, '/').children('Go to the homepage'),
        ]);
      }
    };
    return h.div.class(design === 'field-quest' ? 'field-quest' : '').children(
      h.div.class('shell').children(
        h.button.class(buttonClass('primary', 'sm') + ' skip').on('click', Message.FocusMain()).children('Skip to content'),
        SiteHeader(h, { props: { design, theme, path } }),
        h.main.ref(main).id('main-content').attrs({
          tabindex: '-1',
          'data-route-id': route._tag === 'notFound' ? undefined : route._tag === 'printEdition' ? 'print' : route._tag,
        }).children(h.div.class('wrap').children(page())),
        siteFooter(h),
      ),
      VariantSwitcher && VariantSwitcher(h, {
        props: { active: design, path: routes.print(route).replace(/^#/, ''), documentUrl },
      }),
    );
  },
});
