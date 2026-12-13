// The apps that Everest builds, one record each. The launcher manifests, the review board, the review queue, and the
// contract check (`npm run review:contract`) read them here. The source folder is the authority for Save and agents.
import { Schema } from 'effect';

const Text = Schema.String.check(Schema.isPattern(/\S/));

/** A stable app ID, for example `club-web`. */
export const AppId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*$/)).pipe(Schema.brand('AppId'));
export type AppId = typeof AppId.Type;

export const AppRecord = Schema.Struct({
  id: AppId,
  /** The name that people see. Changes and queue records store it as `app`. */
  name: Text,
  /** The app's page on the development server, for example `/club-web/`. */
  path: Schema.String.check(Schema.isPattern(/^\/[a-z0-9-]+\/$/)),
  /** The app's source folder. A variant's own folder is `<source>/variants/<variant ID>` (`variantFolder`). */
  source: Schema.String.check(Schema.isPattern(/^src\/[a-z0-9-]+$/)),
  /** `review`: the board inspects, edits, and saves its variants, and sends notes to agents. `view`: previews only. */
  support: Schema.Literals(['review', 'view']),
});
export type AppRecord = typeof AppRecord.Type;

export const apps = Schema.decodeUnknownSync(Schema.Array(AppRecord))([
  { id: 'club-web', name: 'Club Web', path: '/club-web/', source: 'src/club-web', support: 'review' },
  { id: 'twitter', name: 'Twitter profile', path: '/twitter/', source: 'src/twitter', support: 'review' },
  { id: 'email', name: 'Email', path: '/email/', source: 'src/email', support: 'view' },
]);

const byId = (id: string) => {
  const app = apps.find(entry => entry.id === id);
  if (!app) throw new Error(`Unknown app ${id}.`);
  return app;
};
export const clubWebApp = byId('club-web');
export const twitterApp = byId('twitter');
export const emailApp = byId('email');

export const appNamed = (name: string) => apps.find(app => app.name === name) ?? null;

/** The folder of a variant's own files. Save writes its `edits.css` there; an agent's variant scope is this folder. */
export const variantFolder = (app: AppRecord, variant: string) => `${app.source}/variants/${variant}`;
