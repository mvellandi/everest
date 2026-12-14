// The contract check: compares the app registry, the manifests, and the review catalog with the files. An error is a
// declaration that a board operation would fail on. A note names an operation that a variant does not support.
import { variantFolder, variantPrefix, type AppRecord } from '../../apps';
import { previewName, type ExperienceManifest } from '../../manifest';
import type { CatalogApp } from './catalog';

/** The file reads of the check, relative to the repository root. Tests give a fake. */
export interface Files {
  exists(path: string): boolean;
  /** The names in a folder, or [] when it does not exist. */
  list(path: string): string[];
  read(path: string): string;
}

export interface Issue { level: 'error' | 'note'; app: string; variant: string | null; message: string }

// The import that Save extends (edit-source.ts `importEdits`): a variant module imports its own stylesheet.
const cssImport = /^import '\.\/[\w-]+\.css';$/m;
// The script of an app page that starts the app.
const moduleScript = /<script type="module" src="([^"]+)"><\/script>/;

export function checkContract(registry: readonly AppRecord[], manifests: readonly ExperienceManifest[], catalog: readonly CatalogApp[], files: Files): Issue[] {
  const issues: Issue[] = [];
  const error = (app: string, variant: string | null, message: string) => issues.push({ level: 'error', app, variant, message });
  const note = (app: string, variant: string | null, message: string) => issues.push({ level: 'note', app, variant, message });

  for (const [field, values] of [['ID', registry.map(app => app.id)], ['name', registry.map(app => app.name)], ['path', registry.map(app => app.path)]] as const) {
    for (const value of new Set(values)) if (values.filter(entry => entry === value).length > 1) error(value, null, `Two apps have the ${field} ${value}.`);
  }
  // A named preview's name is its map tile key and the file name of its visual screenshot.
  const names = manifests.flatMap(manifest => manifest.previews.flatMap(group => group.links.map(link => previewName(manifest.name, group.name, link.label))));
  for (const name of new Set(names)) if (names.filter(entry => entry === name).length > 1) error(name, null, `Two named previews have the name ${name}.`);
  for (const manifest of manifests) {
    // The map opens a preview's page (the URL hash) and focuses the variants that have its route.
    for (const group of manifest.previews) {
      for (const link of group.links) {
        const page = new URL(link.href, 'http://origin/').hash.slice(1) || '/';
        if (group.routeAt && !group.routeAt(page.split('?')[0])) error(manifest.name, group.id ?? null, `The preview ${link.label} opens ${page}, which has no route in ${group.name}.`);
      }
    }
    const app = registry.find(entry => entry.id === manifest.id);
    if (!app) error(manifest.name, null, `The manifest's app ID ${manifest.id} is not in src/workspace/apps.ts.`);
    else if (manifest.name !== app.name || manifest.href !== '.' + app.path) error(app.name, null, 'The manifest name or href differs from its record in src/workspace/apps.ts.');
  }

  for (const app of catalog) {
    if (!files.exists(app.source)) error(app.name, null, `The source folder ${app.source} does not exist.`);
    const ids = app.variants.flatMap(variant => variant.id ? [variant.id] : []);
    for (const id of new Set(ids)) if (ids.filter(entry => entry === id).length > 1) error(app.name, id, `Two variants have the ID ${id}.`);
    for (const folder of files.list(`${app.source}/variants`)) {
      if (!app.variants.some(variant => variant.source === `${app.source}/variants/${folder}`)) {
        error(app.name, folder, `The folder ${app.source}/variants/${folder} is not the source of a variant in the manifest.`);
      }
    }
    // A review app is a page of its own: the development server serves it, and the build needs it as an input.
    let entry: string | null = null;
    if (app.support === 'review') {
      const page = `${app.path.slice(1)}index.html`;
      const script = files.exists(page) ? files.read(page).match(moduleScript)?.[1] : undefined;
      if (!files.exists(page)) error(app.name, null, `The page ${page} does not exist.`);
      else if (!script) error(app.name, null, `The page ${page} loads no module script.`);
      else {
        entry = new URL(script, `http://root/${page}`).pathname.slice(1);
        if (!files.exists(entry)) error(app.name, null, `The entry ${entry} of ${page} does not exist.`);
      }
      if (files.exists(page) && !files.read('vite.config.js').includes(`'${page}'`)) {
        error(app.name, null, `The build does not include ${page}: add it to build.rolldownOptions.input in vite.config.js.`);
      }
    }
    for (const variant of app.variants) {
      if (app.support === 'view') {
        if (variant.id || variant.entry || variant.source) error(app.name, variant.id, `${app.name} is view-only, but ${variant.name} declares a variant ID, entry, or source.`);
        continue;
      }
      if (!variant.capabilities.inspect) {
        error(app.name, variant.id, `${variant.name} needs an ID and an entry, because ${app.name} has review support.`);
        continue;
      }
      if (!variant.entry?.startsWith(app.path)) error(app.name, variant.id, `The entry ${variant.entry} is not under ${app.path}.`);
      if (!variant.routes) note(app.name, variant.id, `${variant.name} declares no routeAt: the board treats it as having every page.`);
      if (!variant.source) {
        note(app.name, variant.id, `${variant.name} has no folder of its own: Save cannot write its styles, and its notes need the shared scope.`);
        continue;
      }
      if (variant.source !== variantFolder(app, variant.id!)) {
        error(app.name, variant.id, `The source ${variant.source} must be ${variantFolder(app, variant.id!)}, the folder that Save and the queue use.`);
        continue;
      }
      if (!files.exists(variant.source)) {
        error(app.name, variant.id, `The source folder ${variant.source} does not exist.`);
        continue;
      }
      const names = files.list(variant.source);
      if (!names.some(name => name.endsWith('.ts') && cssImport.test(files.read(`${variant.source}/${name}`)))) {
        error(app.name, variant.id, `No module in ${variant.source} imports a stylesheet, so Save cannot add edits.css after it.`);
      }
      // Save's rules match only if the page has the prefix: the variant's root class, or the root's data-variant.
      const stylesheets = names.filter(name => name.endsWith('.css') && name !== 'edits.css').map(name => files.read(`${variant.source}/${name}`));
      const prefix = variantPrefix(stylesheets, variant.id!);
      if (entry && files.exists(entry) && prefix.startsWith('[') && !/dataset\.variant|data-variant/.test(files.read(entry))) {
        error(app.name, variant.id, `No stylesheet in ${variant.source} uses the class .${variant.id}, so Save writes ${prefix} rules, but the entry ${entry} does not set data-variant.`);
      }
    }
  }
  return issues;
}
