import { Command, Component, Head, Subscription, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Effect, Schema, Stream } from 'effect';
import { ArrowRight, BookOpen, Clock3, HeartHandshake, Map, PackageOpen, ShoppingBag } from 'lucide';
import { clubRoute } from '../club-web/route-definitions';
import { GetBook } from '../data/club-fixtures';
import type { Book as BookSchema, Chapter } from '../data/domain';
import { AtlasMap } from '../ui/atlas-map';
import { ChapterQuiz } from '../ui/chapter-quiz';
import { chapterList } from '../ui/content';
import { icon } from '../ui/icon';
import { backLink, buttonLink, emptyState, errorState, loadingGrid, pageIntro, routeLink } from '../ui/page';
import { CopySchema, type Copy } from './copy';

type Book = typeof BookSchema.Type;
// Fixed page text is in src/pages/copy.ts, so a variant can replace it and the review board's Save text can edit it.
const routes = clubRoute.subset(['book', 'chapter', 'landscape', 'printEdition']);
const Message = UiSchema.TaggedEnum({ Retry: {}, Scroll: { section: Schema.String } });
const retry = Command.make('RetryAtlasBook', {}, () => GetBook.invalidate().pipe(Effect.as(Component.noop)));
const scrollSection = Command.make('ScrollChapterSection', { args: { section: Schema.String } }, ({ section }) =>
  Effect.callback<void>((resume) => {
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(section);
      target?.scrollIntoView();
      target?.focus({ preventScroll: true });
      resume(Effect.void);
    });
    return Effect.sync(() => cancelAnimationFrame(frame));
  }).pipe(Effect.as(Component.noop)),
);

function bookOverview<Msg>(h: Html.H<Msg>, book: Book, copy: Copy) {
  const first = book.chapters[0];
  return h.div(
    h.section.class('book-hero').children(
      h.div(pageIntro(h, {
        eyebrow: copy.bookEyebrow, title: book.title, intro: book.description,
        children: [
          h.div.class('book-facts').children(
            h.span(icon(h, BookOpen), copy.bookFactChapters), h.span(icon(h, Clock3), copy.bookFactPace), h.span(icon(h, Map), copy.bookFactMap),
          ),
          h.div.class('actions').children(
            first && buttonLink(h, `/book/${first.slug}`, 'primary', 'lg').children(copy.bookStart),
            buttonLink(h, '/book/landscape', 'outline', 'lg').children(copy.bookOpenLandscape),
          ),
        ],
      })),
      h.div.class('book-cover').attrs({ role: 'img', 'aria-label': 'Cover of AI Engineering Atlas' }).children(
        h.div.class('book-cover-top').children(h.span('Big Tech Club'), h.span(copy.bookCoverEdition)),
        h.div.class('book-cover-title').children('AI Engineering', h.br, 'Atlas'),
        AtlasMap(h, { props: { chapters: book.chapters, cover: true } }),
      ),
    ),
    h.section.class('section narrow rule').children(
      h.div.class('section-heading').children(
        h.div(h.p.class('eyebrow').children(copy.bookContentsEyebrow), h.h2(copy.bookContentsTitle)),
        buttonLink(h, '/book/print', 'outline', 'sm').children(icon(h, ShoppingBag), copy.bookPrintLink),
      ),
      chapterList(h, book.chapters),
    ),
  );
}

function landscape<Msg>(h: Html.H<Msg>, book: Book, copy: Copy) {
  return h.div(
    backLink(h, '/book', 'AI Engineering Atlas'),
    pageIntro(h, {
      eyebrow: copy.landscapeEyebrow, title: copy.landscapeTitle, intro: copy.landscapeIntro,
    }),
    h.section.class('section atlas-frame').children(
      AtlasMap(h, { props: { chapters: book.chapters, interactive: true } }),
      h.div.class('atlas-meta').children(h.strong(copy.landscapeMetaTitle), h.span(copy.landscapeMetaRegions)),
    ),
    h.section.class('section narrow').children(chapterList(h, book.chapters)),
  );
}

function printEdition<Msg>(h: Html.H<Msg>, copy: Copy) {
  return h.div.class('narrow').children(
    backLink(h, '/book', 'AI Engineering Atlas'),
    pageIntro(h, {
      eyebrow: copy.printEyebrow, title: copy.printTitle, intro: copy.printIntro,
    }),
    h.section.class('section rule').children(
      icon(h, PackageOpen), h.h2(copy.printPriceTitle),
      h.p.class('intro').children(copy.printPriceText),
    ),
    h.section.class('section rule').children(
      icon(h, HeartHandshake), h.h2(copy.printFreeTitle),
      h.p.class('intro').children(copy.printFreeText),
      h.div.class('actions').children(buttonLink(h, '/book').children(icon(h, BookOpen), copy.printReadOnline)),
    ),
  );
}

function chapterView<Msg>(h: Html.H<Msg>, book: Book, chapter: typeof Chapter.Type, copy: Copy) {
  const index = book.chapters.indexOf(chapter);
  const next = book.chapters[index + 1];
  const questions = chapter.quiz.length;
  const sectionLink = (section: string) => h.a.attr('href', clubRoute.chapter.href({ params: { slug: chapter.slug }, search: { section } }));
  return h.div(
    backLink(h, '/book/landscape', copy.landscapeTitle),
    h.div.class('chapter-header').children(pageIntro(h, {
      eyebrow: `Chapter ${index + 1} / ${book.chapters.length} · ${chapter.region}`, title: chapter.title, intro: chapter.summary,
    })),
    h.div.class('atlas-frame').children(
      AtlasMap(h, { props: { chapters: book.chapters, activeChapter: chapter } }),
      h.div.class('atlas-meta').children(h.strong(chapter.region), h.span(`Region ${String(index + 1).padStart(2, '0')}`)),
    ),
    h.div.class('chapter-layout').children(
      h.nav.class('chapter-toc').attr('aria-label', 'Chapter sections').children(
        h.p.class('eyebrow').children(copy.chapterTocTitle),
        chapter.sections.map((section, sectionIndex) => sectionLink(`part-${sectionIndex}`).children(section.heading)),
        sectionLink('quiz-heading').children(copy.chapterQuizLink),
      ),
      h.article(
        chapter.sections.map((section, sectionIndex) => h.section.class('reading-section').children(
          h.h2.id(`part-${sectionIndex}`).attr('tabindex', '-1').children(section.heading),
          h.p(section.text),
        )),
        h.ol.class('steps').attr('aria-label', 'Chapter workflow').children(chapter.steps.map(step => h.li(step))),
        h.aside.class('callout').children(h.strong(copy.chapterFieldNote), h.p(chapter.callout)),
        h.section.class('reading-section rule').children(
          h.p.class('eyebrow').children(copy.chapterReflectEyebrow),
          h.h2.id('quiz-heading').attr('tabindex', '-1').children(copy.chapterQuizTitle),
          h.p.class('fine').children(`${questions} ${questions === 1 ? 'question' : 'questions'} with feedback. Your progress stays on this device while the page is open.`),
          ChapterQuiz(h, { key: chapter.slug, props: { questions: chapter.quiz } }),
        ),
        h.div.class('actions').children(
          buttonLink(h, next ? `/book/${next.slug}` : '/book/landscape', 'outline')
            .children(next ? `Next · ${next.title}` : copy.chapterReturn, icon(h, ArrowRight)),
        ),
      ),
    ),
  );
}

export const BookPage = Html.component({
  name: 'BookPage',
  props: Schema.Struct({ route: routes, copy: CopySchema }),
  model: Schema.Struct({}),
  message: Message,
  queries: { book: { query: GetBook, args: ({ props }) => props.route._tag === 'printEdition' ? undefined : {} } },
}).make({
  init: () => ({}),
  update: {
    Retry: ($) => $.run(retry.make()),
    Scroll: ($, { section }) => $.run(scrollSection.make({ section })),
  },
  subscriptions: ({ props: { route }, queries }) => route._tag === 'chapter'
    && route.search.section && queries.book._tag === 'Success'
    && queries.book.value.chapters.some(chapter => chapter.slug === route.params.slug)
    ? [Subscription.make('ChapterSection', [route.params.slug, route.search.section], () =>
      Stream.succeed(Message.Scroll({ section: route.search.section! })),
    )] : [],
  head: ({ props: { route, copy }, queries: { book } }) => {
    const chapter = route._tag === 'chapter' && book._tag === 'Success'
      ? book.value.chapters.find(chapter => chapter.slug === route.params.slug)
      : undefined;
    const titles = { book: 'AI Engineering Atlas', chapter: chapter?.title ?? 'Chapter', landscape: copy.landscapeTitle, printEdition: 'Print edition' };
    return [Head.title(`${titles[route._tag]} · Big Tech Club`)];
  },
  view: (h) => {
    const { route, copy } = h.props;
    const book = h.queries.book;
    if (route._tag === 'printEdition') return printEdition(h, copy);
    if (book._tag === 'Initial') {
      const labels = { book: 'Loading the book', chapter: 'Loading chapter', landscape: 'Loading the atlas' };
      return loadingGrid(h, labels[route._tag]);
    }
    if (book._tag === 'Failure') return errorState(h, Message.Retry());
    if (route._tag === 'book') return bookOverview(h, book.value, copy);
    if (route._tag === 'landscape') return landscape(h, book.value, copy);
    const chapter = book.value.chapters.find(entry => entry.slug === route.params.slug);
    return chapter ? chapterView(h, book.value, chapter, copy)
      : emptyState(h, 'not-found', 'Chapter not found', 'This region is not in the atlas.', [
        buttonLink(h, '/book', 'outline').children('Open the book'),
      ]);
  },
});
