import { Head } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Schema } from 'effect';
import { ArrowRight, BookOpen, Radio, Users } from 'lucide';
import { icon } from '../ui/icon';
import { buttonLink, pageIntro } from '../ui/page';
import { CopySchema, type Copy } from './copy';

// The text is in src/pages/copy.ts, so a variant can replace it and the review board's Save text can edit it.
const principles = (copy: Copy) => [
  { icon: BookOpen, title: copy.missionBookTitle, text: copy.missionBookText, action: copy.missionBookAction, to: '/book' },
  { icon: Users, title: copy.missionMembersTitle, text: copy.missionMembersText, action: copy.missionMembersAction, to: '/members' },
  { icon: Radio, title: copy.missionAirtimeTitle, text: copy.missionAirtimeText, action: copy.missionAirtimeAction, to: '/live/apply' },
];

export const MissionPage = Html.component({
  name: 'MissionPage',
  props: Schema.Struct({ copy: CopySchema }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  head: () => [Head.title('The mission · Big Tech Club')],
  view: (h) => h.div.class('narrow').children(
    pageIntro(h, { eyebrow: h.props.copy.missionEyebrow, title: h.props.copy.missionTitle, intro: h.props.copy.missionIntro }),
    principles(h.props.copy).map(item => h.section.class('section rule').children(
      icon(h, item.icon), h.h2(item.title), h.p.class('intro').children(item.text),
      h.div.class('actions').children(buttonLink(h, item.to, 'outline').children(item.action, icon(h, ArrowRight))),
    )),
  ),
});
