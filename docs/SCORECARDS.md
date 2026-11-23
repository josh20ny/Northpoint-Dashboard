# Ministry Scorecards

## Phase 6 development closeout

The scorecard development scope was closed with owner approval on November 22,
2026. See the [Phase 6 closeout record](PHASE_6.md). This approval is for
development only and is not a production release or production-data approval.

### Delivered workflow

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
- **Weekly Sunday history:** the Admin can import the approved SPD weekly
  evaluation workbook into a separate, protected history table. Sunday
  submissions stay on that Sunday; Monday and Tuesday submissions map to the
  preceding Sunday. Online, first-service, second-service and volunteer
  audiences remain distinct. The import stores group counts and numeric
  distributions plus individual timestamps, service choices, ratings, comments
  and source-row references. The original workbook is not stored, and no
  respondent identity is inferred. Individual response details and comments
  have a separate Admin-only API and row-level security policy; the general
  scorecard summary remains aggregate-only. An already imported aggregate
  workbook can be uploaded again once to add its individual details without
  duplicating its Sunday groups. These records are not linked to invented
  service occurrences or Planning Center plans.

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

## Owner-approved SPD rubric and survey history

The owner confirmed the 2026 criteria workbook and weekly responses are one
adult Service Programming Division scorecard, with the rubric effective
2025-11-02. Thirteen rubric categories are retained with their four descriptive
1–4 anchors. The weekly survey provides data for six categories only: Welcome,
Music, Vision, Message, Production and Walk Away feeling. Other categories stay
unreported in historical views, not zero. Ratings retain fractional values.

The approved weekly mapping groups each response by the most recent Sunday and
its audience label. Rows without a valid date or recognized audience are
excluded. Blank ratings stay blank and are excluded from their section average;
fractional ratings are retained. Comments are preserved for Admin review only.
Historical workbook evidence is kept separate from the manual-entry version,
with no automatic overall score or weights inferred from descriptive labels.

### Scope boundaries and later gates

Phase 6 does not add health thresholds, registry rules, attendance correlation,
cross-version blending or automatic scoring from descriptive labels; those
require separate approved definitions. The Admin screen includes the template
catalog, draft and publish controls, CSV and weekly XLSX importers, source
register and audit history.

The owner reviewed the signed-in scorecard result after the development import.
Production deployment, production data changes, and production privacy and
retention decisions remain separate release gates.
