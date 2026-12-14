import { Effect, Schema } from 'effect';

export const Quiz = Schema.Struct({
  prompt: Schema.String,
  correct: Schema.String,
  distractor: Schema.String,
  rationale: Schema.String,
});

export const Chapter = Schema.Struct({
  slug: Schema.String,
  title: Schema.String,
  region: Schema.String,
  x: Schema.Finite,
  y: Schema.Finite,
  summary: Schema.String,
  sections: Schema.Array(Schema.Struct({ heading: Schema.String, text: Schema.String })),
  steps: Schema.Array(Schema.String),
  callout: Schema.String,
  quiz: Schema.Array(Quiz),
});

export const Book = Schema.Struct({
  title: Schema.String,
  subtitle: Schema.String,
  description: Schema.String,
  chapters: Schema.Array(Chapter),
});

export const Member = Schema.Struct({
  slug: Schema.String,
  name: Schema.String,
  initials: Schema.String,
  city: Schema.String,
  region: Schema.String,
  specialty: Schema.String,
  interest: Schema.String,
  focus: Schema.String,
  exploring: Schema.String,
  links: Schema.Array(Schema.Struct({ label: Schema.String, url: Schema.String })),
});

const schedule = {
  eyebrow: Schema.String,
  title: Schema.String,
  description: Schema.String,
  date: Schema.String,
  duration: Schema.String,
  program: Schema.Array(Schema.Struct({ time: Schema.String, title: Schema.String })),
};

export const Program = Schema.Struct({
  live: Schema.Struct({
    ...schedule,
    chat: Schema.Array(Schema.Struct({ author: Schema.String, message: Schema.String })),
  }),
  upcoming: Schema.Struct(schedule),
  archive: Schema.Array(Schema.Struct({
    slug: Schema.String,
    title: Schema.String,
    guest: Schema.String,
    date: Schema.String,
    duration: Schema.String,
  })),
});

export const ClubFixtures = Schema.Struct({
  book: Book,
  members: Schema.Array(Member),
  program: Program,
});

export const Post = Schema.Struct({
  id: Schema.String,
  date: Schema.String,
  text: Schema.String,
  link: Schema.String,
  label: Schema.String,
  likes: Schema.Int,
  pinned: Schema.Boolean,
});

export const LiveSession = Schema.Struct({
  topic: Schema.String,
  state: Schema.Literals(['in-progress', 'recap']),
  label: Schema.String,
  summary: Schema.String,
});

export const Profile = Schema.Struct({
  name: Schema.String,
  handle: Schema.String,
  bio: Schema.String,
  followers: Schema.Int,
  session: Schema.optionalKey(LiveSession),
  posts: Schema.Array(Post),
});

export class FixtureError extends Schema.TaggedError<FixtureError, { readonly brand: unique symbol }>()('FixtureError', {
  fixture: Schema.String,
  message: Schema.String,
}) {}

export const decodeFixture = <S extends Schema.Top>(fixture: string, schema: S, value: unknown) =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError((error) => new FixtureError({ fixture, message: error.message })),
  );
