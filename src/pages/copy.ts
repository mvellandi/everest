// Text of the shared pages. Each key holds one plain text. A variant replaces keys in its own copy.ts
// (src/<app>/variants/<id>/copy.ts). Keys start with the page name. Text built from data stays in the page.
// The review board's Save text edits these values (src/workspace/review/queue/text-source.ts).
import { Schema } from 'effect';

export const defaultCopy = {
  liveEyebrow: 'Big Tech Club Live',
  liveTitle: 'Bring a question. See the work.',
  liveIntro: 'Demos, practical interviews, and considered conversations about AI engineering. All sessions in this prototype are simulated.',
  liveTabsLabel: 'Program states',
  liveTabLive: 'Live',
  liveTabUpcoming: 'Upcoming',
  liveTabArchive: 'Archive',
  liveChatEyebrow: 'Local demo',
  liveChatTitle: 'Chat',
  liveChatYou: 'You (demo):',
  liveChatLabel: 'Your demo message',
  liveChatPlaceholder: 'Add a question or observation',
  liveChatPost: 'Post locally',
  liveScheduleTitle: 'Program',
  liveRunOfShow: 'Run of show',
  liveUpcomingBadge: 'Upcoming',
  livePitchSegment: 'Pitch a segment',
  liveApplyShort: 'Apply for a short contribution',
  livePlannedRunOfShow: 'Planned run of show',
  liveArchiveEyebrow: 'Past field notes',
  liveArchiveTitle: 'Session archive',
  livePlayRecording: 'Play recording',
  missionEyebrow: 'An independent public club',
  missionTitle: 'Learn in the open. Help others find their way.',
  missionIntro: 'Big Tech Club makes AI engineering education available to anyone and gives practitioners a place to find each other and share what they learn.',
  missionBookTitle: 'Keep the book public',
  missionBookText: 'The book is free to read online. The proposed $20 print edition sends all proceeds after expenses to a digital literacy charity.',
  missionBookAction: 'Read the book',
  missionMembersTitle: 'Make people easy to find',
  missionMembersText: 'Browse by location, specialty, and interest. Each member chooses what to share and where to send a reader next.',
  missionMembersAction: 'Find members',
  missionAirtimeTitle: 'Give good ideas airtime',
  missionAirtimeText: 'Pitch a timed walkthrough, join a short interview, or bring a perspective to a topic the show is already covering.',
  bookEyebrow: 'The Big Tech Club field guide',
  bookFactChapters: 'Five chapters',
  bookFactPace: 'Read at your pace',
  bookFactMap: 'One shared map',
  bookStart: 'Start chapter one',
  bookOpenLandscape: 'Open the landscape',
  bookCoverEdition: 'Field guide · 01',
  bookContentsEyebrow: 'Your route',
  bookContentsTitle: 'Contents',
  bookPrintLink: '$20 print edition',
  landscapeEyebrow: 'A visual table of contents',
  landscapeTitle: 'The landscape',
  landscapeIntro: 'Choose any region to open its chapter. Or follow the route from the Survey Coast to the Watchtower.',
  landscapeMetaTitle: 'Choose a landmark to begin',
  landscapeMetaRegions: 'Five chapter regions',
  printEyebrow: 'A copy for your desk',
  printTitle: 'The $20 print edition',
  printIntro: 'The complete AI Engineering Atlas, with the full landscape and a regional map at the start of every chapter.',
  printPriceTitle: 'What the price supports',
  printPriceText: 'The price covers printing and fulfillment first. All proceeds after expenses go to a digital literacy charity. The charity selection and expense policy remain open decisions.',
  printFreeTitle: 'Reading stays free',
  printFreeText: 'The print program has not opened for orders. You can read every chapter online now.',
  printReadOnline: 'Read online for free',
  chapterTocTitle: 'In this chapter',
  chapterQuizLink: 'Knowledge check',
  chapterFieldNote: 'Field note',
  chapterReflectEyebrow: 'Pause and reflect',
  chapterQuizTitle: 'Check your understanding',
  chapterReturn: 'Return to the landscape',
  membersEyebrow: 'People make the club',
  membersTitle: 'Member directory',
  membersIntro: 'Find practitioners by where they are based, the work they do, and the subjects they want to explore.',
  membersFilterPlace: 'Location or region',
  membersFilterSpecialty: 'Specialty',
  membersFilterInterest: 'Interest',
  membersReset: 'Reset filters',
  membersEmptyTitle: 'No members on this trail',
  membersEmptyText: 'Try a wider region or remove one of the filters.',
  membersResetAll: 'Reset all filters',
  memberAskAbout: 'Ask me about',
  memberExploring: 'Exploring now',
  memberClubInterest: 'Club interest',
  memberNextTitle: 'Useful places to go next',
  memberRecommended: 'Recommended chapter',
  memberLocationsNote: ' Member locations are approximate. Members choose which links to publish.',
  contributeBack: 'Live program',
  contributeEyebrow: 'Bring a useful example',
  contributeTitle: 'Contribute to a session',
  contributeIntro: 'Tell the hosts what you would share and what viewers would learn. This prototype creates a local preview and sends nothing.',
  contributeFormatLabel: 'Contribution format',
  contributeFormatSegment: 'Programmed segment',
  contributeFormatShort: 'Short interview or topic contribution',
  contributeWorkingTitle: 'Working title',
  contributeExampleLabel: 'What example would you bring?',
  contributeTakeawayLabel: 'What should viewers take away?',
  contributeSubmit: 'Preview application',
  contributeFine: 'Your application stays in this browser view. No data is transmitted.',
  contributeExampleHeading: 'Example',
  contributeTakeawayHeading: 'Audience takeaway',
};

export type CopyKey = keyof typeof defaultCopy;
export type Copy = { readonly [K in CopyKey]: string };
/** A variant's replacements for some keys. */
export type CopyOverrides = Partial<Copy>;

export const CopySchema = Schema.Struct(
  Object.fromEntries(Object.keys(defaultCopy).map(key => [key, Schema.String])) as { [K in CopyKey]: typeof Schema.String },
);

export const resolveCopy = (overrides: CopyOverrides = {}): Copy => ({ ...defaultCopy, ...overrides });

/** The program tabs. Labels come from the copy, so a variant can rename a tab and keep its declared state. */
/**
 * The accessible name of a recording's play button: the visible text first (WCAG 2.5.3, Label in Name), then the
 * title, so that the buttons have different names.
 */
export const playLabel = (copy: Pick<Copy, 'livePlayRecording'>, title: string) => `${copy.livePlayRecording}: ${title}`;

export const programTabs = [
  { value: 'live', label: 'liveTabLive' },
  { value: 'upcoming', label: 'liveTabUpcoming' },
  { value: 'archive', label: 'liveTabArchive' },
] as const satisfies readonly { value: string; label: CopyKey }[];
