// The review catalog: what each app and variant gives the review board, and what the board, Save, and agents can do
// with it. It is one serializable record for people (the contract check's table) and for agents
// (`npm run review:contract -- --json`, and `--schema` for its JSON Schema). Capabilities follow from declarations only;
// check.ts compares the declarations with the files.
import { Schema } from 'effect';
import { AppRecord, type AppRecord as App } from '../../apps';
import { StateAction, type ExperienceManifest, type PreviewGroup } from '../../manifest';

// The descriptions go into the JSON Schema that agents read.
export const Capabilities = Schema.Struct({
  view: Schema.Boolean.annotate({ description: 'The map and the launcher show the variant\'s named previews.' }),
  inspect: Schema.Boolean.annotate({ description: 'The board can select elements in the variant, edit values as drafts, and write notes.' }),
  save: Schema.Boolean.annotate({ description: 'Save writes style drafts to the variant\'s own folder and commits them without an agent.' }),
  agent: Schema.Literals(['variant', 'shared', 'none']).annotate({
    description: 'The write scope of an agent request: the variant\'s own folder, the shared files only, or no agent requests.',
  }),
}).annotate({ description: 'What the review board, Save, and agents can do with a variant.' });
export type Capabilities = typeof Capabilities.Type;

export const CatalogVariant = Schema.Struct({
  /** The variant ID, or null for a view-only preview group. */
  id: Schema.NullOr(Schema.String),
  name: Schema.String,
  /** The variant's entry URL without a route, relative to the development server. */
  entry: Schema.NullOr(Schema.String),
  source: Schema.NullOr(Schema.String).annotate({ description: 'The variant\'s own folder, or null when its design is in shared files.' }),
  routes: Schema.Boolean.annotate({ description: 'The variant maps paths to route IDs, so the board focuses only variants that have the page.' }),
  actions: Schema.Array(StateAction),
  previews: Schema.Array(Schema.Struct({ label: Schema.String, path: Schema.String })),
  capabilities: Capabilities,
});
export type CatalogVariant = typeof CatalogVariant.Type;

export const CatalogApp = Schema.Struct({ ...AppRecord.fields, variants: Schema.Array(CatalogVariant) });
export type CatalogApp = typeof CatalogApp.Type;
export const Catalog = Schema.Array(CatalogApp);

/** A preview link as a path on the development server, for example `/club-web/?variant=field-quest#/book`. */
const pathOf = (href: string) => new URL(href, 'http://origin/').href.replace('http://origin', '');

export function capabilitiesOf(app: App, group: PreviewGroup): Capabilities {
  const inspect = app.support === 'review' && Boolean(group.id && group.entry);
  return {
    view: group.links.length > 0,
    inspect,
    save: inspect && Boolean(group.source),
    agent: !inspect ? 'none' : group.source ? 'variant' : 'shared',
  };
}

/** The catalog of the registered apps. A manifest without a registered app is left out; check.ts reports it. */
export function catalogOf(registry: readonly App[], manifests: readonly ExperienceManifest[]): CatalogApp[] {
  return registry.flatMap(app => {
    const manifest = manifests.find(entry => entry.id === app.id);
    return manifest ? [{
      ...app,
      variants: manifest.previews.map(group => ({
        id: group.id ?? null, name: group.name, entry: group.entry ? pathOf(group.entry) : null, source: group.source ?? null,
        routes: Boolean(group.routeAt), actions: group.actions ?? [],
        previews: group.links.map(link => ({ label: link.label, path: pathOf(link.href) })),
        capabilities: capabilitiesOf(app, group),
      })),
    }] : [];
  });
}

/** The JSON Schema of the catalog, for agents that read `npm run review:contract -- --json`. */
export const catalogJsonSchema = () => Schema.toJsonSchemaDocument(Catalog);
