import { Schema } from 'effect';
import { clubWebApp, variantFolder } from '../workspace/apps';
import { StateAction, type ExperienceManifest } from '../workspace/manifest';
import { defaultVariant } from './default';
import { matchClubRoute } from './route-definitions';
import { resolveCopy } from '../pages/copy';
import { routeActions, variantActions } from './state-actions';
import { variants } from './variants.dev';

const href = '.' + clubWebApp.path;

function previewUrl(variant: string, path: string, scenario?: string) {
  const parameters = new URLSearchParams();
  if (variant !== defaultVariant.id) parameters.set('variant', variant);
  if (scenario) parameters.set('scenario', scenario);
  const query = parameters.toString();
  return href + (query ? '?' + query : '') + (path === '/' ? '' : '#' + path);
}

export const clubWebManifest: ExperienceManifest = {
  id: clubWebApp.id,
  name: clubWebApp.name,
  href,
  previews: variants.map(variant => ({
    name: variant.name,
    id: variant.id,
    entry: previewUrl(variant.id, '/'),
    source: variantFolder(clubWebApp, variant.id),
    routeAt: (pathname: string) => matchClubRoute(variant.routes, pathname),
    actions: Schema.decodeUnknownSync(Schema.Array(StateAction))([
      ...Object.keys(variant.routes.routes).flatMap(route => routeActions[route]?.(resolveCopy(variant.copy)) ?? []),
      ...variantActions[variant.id] ?? [],
    ]),
    links: variant.previews.map(preview => ({
      label: preview.label,
      href: previewUrl(variant.id, preview.path, preview.scenario),
    })),
  })),
};
