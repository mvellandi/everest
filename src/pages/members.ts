import { Command, Component, Head, Router, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Effect, Schema } from 'effect';
import { ArrowUpRight, BookOpen, MapPin, Users } from 'lucide';
import { clubRoute } from '../club-web/route-definitions';
import { GetMember, GetMembers } from '../data/club-fixtures';
import type { Member } from '../data/domain';
import { MemberCard } from '../ui/content';
import { icon } from '../ui/icon';
import { backLink, buttonClass, buttonLink, emptyState, errorState, loadingGrid, pageIntro, routeLink } from '../ui/page';
import { SelectField } from '../ui/select-field';
import { CopySchema, type Copy } from './copy';

const directoryRoute = clubRoute.subset(['members']);
const profileRoute = clubRoute.subset(['member']);
const Filter = Schema.Literals(['place', 'specialty', 'interest']);
type Filters = typeof directoryRoute.Type.search;
const filterNames = ['place', 'specialty', 'interest'] as const;
const anyOption = { value: 'all', label: 'Any' };
// Fixed page text is in src/pages/copy.ts, so a variant can replace it and the review board's Save text can edit it.
const labels = (copy: Copy) => ({ place: copy.membersFilterPlace, specialty: copy.membersFilterSpecialty, interest: copy.membersFilterInterest });
const MemberMessage = UiSchema.TaggedEnum({ Retry: {} });
const DirectoryMessage = UiSchema.TaggedEnum({
  Retry: {},
  Filtered: { name: Filter, value: Schema.String },
  Reset: {},
});
const retryDirectory = Command.make('RetryDirectory', {}, () => GetMembers.invalidate().pipe(Effect.as(Component.noop)));
const retryMember = Command.make('RetryMember', { args: { slug: Schema.String } },
  ({ slug }) => GetMember.invalidate({ slug }).pipe(Effect.as(Component.noop)));

function filterOptions(members: readonly typeof Member.Type[]) {
  const options = (values: readonly string[]) => [anyOption, ...[...new Set(values)].sort().map(value => ({ value, label: value }))];
  return {
    place: options(members.flatMap(member => [member.city, member.region])),
    specialty: options(members.map(member => member.specialty)),
    interest: options(members.map(member => member.interest)),
  };
}

export const DirectoryPage = Html.component({
  name: 'DirectoryPage',
  props: Schema.Struct({ route: directoryRoute, copy: CopySchema }),
  model: Schema.Struct({}),
  message: DirectoryMessage,
  queries: { members: { query: GetMembers, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: {
    Retry: ($) => $.run(retryDirectory.make()),
    Filtered: ($, { name, value }) => $.run(Router.patchSearch(
      clubRoute, $.props.route, { [name]: value === 'all' ? undefined : value },
    ).pipe(Command.asNoop)),
    Reset: ($) => $.run(Router.patchSearch(
      clubRoute, $.props.route, { place: undefined, specialty: undefined, interest: undefined },
    ).pipe(Command.asNoop)),
  },
  head: () => [Head.title('Member directory · Big Tech Club')],
  view: (h) => {
    const { copy } = h.props;
    const members = h.queries.members;
    if (members._tag === 'Initial') return loadingGrid(h, 'Loading members', 6);
    if (members._tag === 'Failure') return errorState(h, DirectoryMessage.Retry());
    const options = filterOptions(members.value);
    const filters: Partial<Record<typeof Filter.Type, string>> = {};
    for (const name of filterNames) {
      const value = h.props.route.search[name];
      if (value && value !== 'all' && options[name].some(entry => entry.value === value)) filters[name] = value;
    }
    const active = Object.values(filters);
    const results = members.value.filter(member =>
      (!filters.place || member.city === filters.place || member.region === filters.place) &&
      (!filters.specialty || member.specialty === filters.specialty) &&
      (!filters.interest || member.interest === filters.interest),
    );
    return h.div(
      pageIntro(h, {
        eyebrow: copy.membersEyebrow, title: copy.membersTitle, intro: copy.membersIntro,
      }),
      h.div.class('filters').attrs({ 'data-review-id': 'directory-filters', role: 'group', 'aria-label': 'Member filters' }).children(
        filterNames.map(name => SelectField(h, {
          key: name,
          props: { label: labels(copy)[name], name, value: filters[name] ?? 'all', options: options[name] },
          onEmit: { Changed: ({ value }) => DirectoryMessage.Filtered({ name, value }) },
        })),
        h.button.class(buttonClass('outline')).disabled(!active.length).on('click', DirectoryMessage.Reset()).children(copy.membersReset),
      ),
      h.div.class('results-meta').children(
        h.p.attr('role', 'status').children(h.strong(String(results.length)), results.length === 1 ? ' member' : ' members'),
        h.div.class('active-filters').children(active.map(value => h.span.class('badge badge-secondary').children(value))),
      ),
      results.length
        ? h.div.class('member-grid').attr('data-review-id', 'member-grid').children(results.map(member =>
          MemberCard(h, { key: member.slug, props: { member, filters } }),
        ))
        : emptyState(h, 'directory-empty', copy.membersEmptyTitle, copy.membersEmptyText, [
          h.button.class(buttonClass('outline')).on('click', DirectoryMessage.Reset()).children(copy.membersResetAll),
        ]),
    );
  },
});

const readingBySpecialty: Readonly<Record<string, string>> = {
  Evaluation: 'evaluate', Retrieval: 'ground', Operations: 'operate', Workflow: 'workflow',
};

export const MemberPage = Html.component({
  name: 'MemberPage',
  props: Schema.Struct({ route: profileRoute, copy: CopySchema }),
  model: Schema.Struct({}),
  message: MemberMessage,
  queries: { member: { query: GetMember, args: ({ props }) => props.route.params, dropPrevious: true } },
}).make({
  init: () => ({}),
  update: { Retry: ($) => $.run(retryMember.make($.props.route.params)) },
  head: ({ queries }) => [Head.title(`${queries.member._tag === 'Success' ? queries.member.value?.name ?? 'Member profile' : 'Member profile'} · Big Tech Club`)],
  view: (h) => {
    const { copy } = h.props;
    const data = h.queries.member;
    if (data._tag === 'Initial') return loadingGrid(h, 'Loading member profile');
    if (data._tag === 'Failure') return errorState(h, MemberMessage.Retry());
    const member = data.value;
    if (!member) {
      return emptyState(h, 'not-found', 'Member not found', 'This profile is not in the prototype directory.', [
        buttonLink(h, '/members', 'outline').children('Browse members'),
      ]);
    }
    const search: Filters = h.props.route.search;
    const directory = clubRoute.print(clubRoute.members({ search })).replace(/^#/, '');
    return h.div.class('narrow').children(
      backLink(h, directory, copy.membersTitle),
      h.section.class('profile').attrs({ 'data-review-id': 'member-profile', 'data-review-key': member.slug }).children(
        h.div(
          pageIntro(h, { eyebrow: `${member.city} · ${member.region}`, title: member.name, intro: member.focus }),
          h.dl.class('profile-details').children(
            h.div(h.dt(copy.memberAskAbout), h.dd(member.specialty)),
            h.div(h.dt(copy.memberExploring), h.dd(member.exploring)),
            h.div(h.dt(copy.memberClubInterest), h.dd(member.interest)),
          ),
        ),
        h.span.class('avatar').attr('aria-hidden', 'true').children(member.initials),
      ),
      h.section.class('section rule').attrs({ 'data-review-id': 'member-links', 'data-review-key': member.slug }).children(
        h.p.class('eyebrow').children(`Selected by ${member.name.split(' ')[0]}`),
        h.h2(copy.memberNextTitle),
        h.div.class('link-list').children(
          member.links.map(({ url, label }) => h.a.attrs({ href: url, target: '_blank', rel: 'noreferrer' })
            .children(h.span(`${label} · example`), icon(h, ArrowUpRight))),
          routeLink(h, `/book/${readingBySpecialty[member.specialty] ?? 'frame'}`).children(
            h.span.class('cluster').children(icon(h, BookOpen), copy.memberRecommended), icon(h, ArrowUpRight),
          ),
          h.a.attr('href', clubRoute.members.href({ search: { place: member.city } })).children(
            h.span.class('cluster').children(icon(h, Users), `More members in ${member.city}`), icon(h, ArrowUpRight),
          ),
        ),
      ),
      h.p.class('fine section').children(icon(h, MapPin), copy.memberLocationsNote),
    );
  },
});
