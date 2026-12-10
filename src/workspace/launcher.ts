import { Head } from 'effect/ui';
import { BrowserHost, Html } from 'effect/ui/html';
import { Schema } from 'effect';
import { applicationRoot, launchApplication } from '../ui/mount';
import { experiences } from './experiences.dev';
import './launcher.css';

const Launcher = Html.component({
  name: 'Launcher',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  head: () => [Head.title('Workspace · Everest')],
  view: (h) => h.main.class('workspace').children(
    h.header('Everest'),
    h.h1('UX workspace'),
    h.p.class('tools').children(
      h.a.attr('href', './review/').children('Review board'),
      ' · See every page on one map, edit a page in place, and compare its variants.',
    ),
    h.nav.attr('aria-label', 'Experiences').children(experiences.map(app => h.section(
      h.h2(h.a.attr('href', app.href).children(app.name)),
      h.details(
        h.summary.attr('aria-label', `${app.name} previews`).children('Previews'),
        app.previews.map(group => h.div.class('preview-group').children(
          h.h3(group.name),
          h.ul.children(group.links.map(link => h.li(h.a.attr('href', link.href).children(link.label)))),
        )),
      ),
    ))),
  ),
});

void launchApplication(BrowserHost.mount(Launcher, {}, applicationRoot()), import.meta.hot);

if (import.meta.hot) import.meta.hot.accept();
