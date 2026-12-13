import { twitterApp, variantFolder } from '../workspace/apps';
import type { ExperienceManifest } from '../workspace/manifest';
import { defaultVariant } from './default';
import { variants } from './variants.dev';

export { emptyProfileScenario } from './default';

const href = '.' + twitterApp.path;

export const twitterManifest: ExperienceManifest = {
  id: twitterApp.id,
  name: twitterApp.name,
  href,
  previews: variants.map(variant => ({
    name: variant.name,
    id: variant.id,
    entry: href + (variant.id === defaultVariant.id ? '' : '?variant=' + encodeURIComponent(variant.id)),
    // The default design (profile) is in the shared files of src/twitter. Only the other variants have their own folder.
    ...variant.id === defaultVariant.id ? {} : { source: variantFolder(twitterApp, variant.id) },
    links: variant.previews.map(preview => {
      const parameters = new URLSearchParams();
      if (variant.id !== defaultVariant.id) parameters.set('variant', variant.id);
      if (preview.scenario) parameters.set('scenario', preview.scenario);
      const query = parameters.toString();
      return { label: preview.label, href: href + (query ? '?' + query : '') };
    }),
  })),
};
