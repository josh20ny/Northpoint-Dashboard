# Phase 7 · Ministry health policies

**Status: CLOSED FOR DEVELOPMENT — December 14, 2026, with owner approval.**
This closes the approved development scope for code-defined health policies
and readable ministry cards. It does not approve production deployment,
production data changes, unattended processing, or production privacy and
retention policy.

## Delivered scope

- Code-defined, server-evaluated health policies with each policy kept separate
  from its evaluator. The retired Admin policy editor remains out of scope.
- Health cards for Service Programming, Giving, Waumba Land, UpStreet, Transit,
  InsideOut, and Connection.
- Ministry-specific evidence rules, comparison windows, denominators, status
  reasons, and insufficient-data behavior.
- Aggregate-only results for policies that use person-linked source facts;
  person-level facts remain server-side.
- Shared and Guest Services teams remain serving scopes on Connection, not
  separately scored ministries in this phase.

## Accepted data limitations

Closing Phase 7 accepts the implemented formulas and their honest handling of
missing evidence. It does not promise that every indicator can be scored from
the currently available source history.

- Connection interest-to-join needs complete People and Groups data, adequate
  cohort size, and enough observed joins.
- Connection group-count and participant comparisons require complete evidence
  from the exact Sundays being compared. A later sync cannot reconstruct a
  missing historical Sunday; nearby snapshots are not substituted.
- Other ministry indicators continue to show Insufficient data when their
  approved evidence floors or source-coverage requirements are not met.

These source-data limitations do not change the approved policies or block this
development closeout. Follow-up syncs and future exact-date source observations
may improve the displayed evidence.

## Verification

On the closeout date, all 13 focused Phase 7 policy, source, API, and UI test
files passed (60 tests), and the workspace typecheck passed.
Automated preview capture is unauthenticated; this closeout does not claim an
automated signed-in visual walkthrough of every card.

## Separate release gates

Age-based freshness thresholds, production privacy and small-count suppression,
weekly report destination and auto-send approval, production data changes,
deployment, retention, and unattended processing remain separate decisions.
No production release or production data change is authorized by this closeout.
