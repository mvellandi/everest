// A valid review request for queue tests. Tests change only the fields they need.
import type { Submission } from '../../src/workspace/review/queue/protocol.ts';
import { clubWebApp } from '../../src/workspace/apps.ts';

export const baseCommit = 'a'.repeat(40);
export const requestUrl = '/club-web/?variant=field-quest#/members';

export const styleSubmission: Submission = {
  key: 'initial-draft', version: 4, kind: 'review-change-set', authorization: 'reviewer', baseCommit,
  app: clubWebApp.id, variant: 'field-quest',
  changes: [{
    id: 'draft', updatedAt: '2026-12-01T10:00:00Z', routeId: 'members', path: '/members', url: requestUrl,
    app: clubWebApp.id, variant: 'field-quest', variantName: 'Field Quest', scenario: null, theme: 'light',
    viewport: { width: 390, height: 844 }, scope: { instances: 'one', media: '(max-width: 480px)', interaction: 'base' }, action: null,
    style: { property: 'padding-top', before: '16px', after: '28px' }, text: null, note: null, group: null,
    element: {
      reviewId: 'member-card', reviewKey: 'mina-rao', anchor: '[data-review-id="member-card"]', path: '', similar: null, classed: null,
      selector: '[data-review-id="member-card"][data-review-key="mina-rao"]', rule: '.directory .member-card:nth-of-type(1)', label: 'member-card (mina-rao)', text: 'Mina Rao',
      source: { component: 'MemberCard', instancePath: '/ClubWeb/DirectoryPage[]/MemberCard[mina-rao]', file: null, line: null },
      state: null,
    },
  }],
};

/** The same request as a note, or in another variant. */
export function variantOf(submission: Submission, options: { key: string; variant?: string; note?: string }): Submission {
  const variant = options.variant ?? submission.variant;
  return {
    ...submission, key: options.key, variant,
    changes: submission.changes.map(change => ({
      ...change, variant,
      ...(options.note ? { style: null, note: options.note } : {}),
    })),
  };
}
