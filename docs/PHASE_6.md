# Phase 6 · Configurable ministry scorecards

**Status: CLOSED FOR DEVELOPMENT — November 22, 2026, with owner approval.**
This closes the implemented scorecard development scope. It does not approve
production deployment, production data changes, unattended processing, or
production privacy and retention policy.

## Delivered scope

- Admin-managed scorecard templates with immutable, effective-dated versions.
- Manual staff observations, including personal response revision and aggregate
  views that do not expose another person's response text.
- Dated service occurrences with optional display of an already-linked Planning
  Center Services plan. Scorecards do not create or infer a service occurrence
  or plan link.
- Aggregate CSV imports and the protected SPD weekly-history XLSX import.
- Separate evidence modes and versions for manual observations and imported
  survey results; missing values remain unreported, and descriptive labels do
  not receive inferred scores or weights.
- Admin-only historical response details and comments, protected by the API
  permission check and database row-level security.

## Approved SPD history

The owner approved the 2026 SPD criteria and weekly evaluation as one adult
Service Programming scorecard. The criteria version is effective November 2,
2025; manual scoring begins November 22, 2026. The 13 rubric categories retain
their descriptive 1–4 anchors. The historical survey provides ratings for six
categories only; fractional scores are retained, and missing ratings are
excluded from averages rather than treated as zero.

The approved workbook is imported into development: 298 response details across
144 Sunday/audience groups, covering November 2, 2025 through November 15, 2026.
One incomplete row was excluded. Of the imported responses, 174 include
comments. The original workbook and respondent identities are not stored.
Comments and individual responses remain Admin-only; general scorecard reads
remain aggregate-only.

## Review and verification

The owner reviewed the signed-in scorecard result and approved the development
closeout on November 22, 2026. The development import returned success, and the
database count was verified. Focused parser and API authorization tests, the
isolated scorecard database tests, and the workspace typecheck passed. The
automated preview browser remains unauthenticated, so this closeout does not
claim automated visual verification of signed-in screens.

## Separate release gates

This closeout is for development only. Production schema changes follow the
Replit Publish review flow; production import, deployment, retention and
deletion policy, and unattended processing require their own approval. Later
roadmap phases remain open.
