# Ministry Scorecards

## Phase 6 development workflow

The scorecard workflow is available on the ministry pages for Service Programming,
Waumba Land, UpStreet, Transit and InsideOut. Admins create a template and its
first draft together, edit later drafts, preview the exact definition and publish
it with an effective date and note. Published versions cannot be changed; a
revision requires a new draft. Results attach to the version effective on the
service's local date, and trends stay separated by exact version.

Every version explicitly accepts one evidence mode:

- **Manual staff form:** staff and leaders can submit a dated observation. Each
  person can see and revise only their own manual response; other viewers receive
  aggregate counts and distributions, not response text.
- **Aggregate sheet distribution:** an Admin imports a CSV with
  `questionId,value,count` columns, a confirmed response count, a service
  occurrence and a selected scorecard version. Text answers are not accepted as
  aggregate data. The original file is not stored; its filename, SHA-256 digest,
  counts and source-row references are recorded. Corrections append a new source
  record and preserve the prior entry.

The evidence mode is fixed within each version. Manual observations and imported
survey distributions must use separate versions, so unlike populations are not
silently combined. Results show per-question counts and distributions. Numeric
scores are calculated only from explicit weights, scale bounds or choice score
values in that published definition. Unmapped labels remain unscored. Missing
evidence is not zero; the quality state distinguishes complete, partial,
insufficient and missing evidence.

Service occurrences include their local service date, time and time zone. A
Planning Center Services plan title is shown when a staged plan is linked to the
occurrence. The scorecard does not create or infer a plan link.

## Legacy-source review

The legacy review queue lists candidate labels from the historical scorecard
workbooks, including the 2019 chart-data and 2020 scorecard sheets. These
candidates are informational only. Existing labels such as Welcome, Music,
Vision, Message, Production, Walk Away, Engage, Involve, Challenge, Double,
Triple and Homerun have no automatic mapping, default weight or score.
Owner-confirmed interpretation and source validation are still required before
those historical values are imported or compared.

## Scope and remaining gates

Phase 6 does not add health thresholds, registry rules, attendance correlation,
cross-version blending or automatic workbook mappings; those require separate
approved definitions. The Admin screen includes the template catalog, draft and
publish controls, source register, legacy review queue and audit history.

Before closing Phase 6, an authorized owner should review the signed-in workflow,
confirm the scorecard definitions and historical mappings, and approve any
historical imports. This development implementation is not production approval.
