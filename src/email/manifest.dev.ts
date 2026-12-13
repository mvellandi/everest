import { emailApp } from '../workspace/apps';
import type { ExperienceManifest } from '../workspace/manifest';

const href = '.' + emailApp.path;

export const emailManifest: ExperienceManifest = {
  id: emailApp.id,
  name: emailApp.name,
  href,
  previews: [{ name: 'Chapter announcement', links: [{ label: 'Frame the problem', href }] }],
};
