# Configurable Health and Next-step Scorecards

Phase 5B comparisons keep their approved direction and color behavior. Phase 7 adds a separate health-rule layer; it does not change Phase 5B comparisons, ministry values, or Phase 6 scorecards.

## Phase 7 implementation contract

Admins can create/edit drafts, preview 12 or 52 historical Sundays, and publish
immutable effective-dated versions with an audit note. Only supported existing
aggregate measures are accepted. Giving donor signals and arbitrary expressions
are rejected. Health reads use the Phase 5B resolved values or the approved
Service Programming adult-attendance aggregate, including source quality,
denominator and freshness, so health rules cannot select or add sources.

The registry supports `higher`, `lower`, and `target` directions. For higher
rules, a value at/above the healthy boundary is healthy and a value at/above
the watch boundary is watch. Lower rules use the inverse comparison. Target
rules classify by absolute distance from the explicit target. The reference is
the previous week or target; the displayed difference is current minus
reference. Minimum evidence is an Admin-entered denominator floor.

No rule values are seeded. Missing, partial, stale/invalidated, insufficient
and unconfigured states stay distinct from healthy/watch/at-risk. The current
stale classification follows explicit source quality; an age-based freshness
threshold remains undecided. Historical health results are recomputed from
immutable published versions and existing observations on read; no observation
or prior rule version is overwritten. Effective rule changes are marked in
health history.

## Requirements
Admin configures metric/ministry applicability, reference, direction, explicit
healthy/watch thresholds, minimum evidence and effective dates. Composite
weights remain unavailable until explicitly approved. Distinguish unconfigured
and insufficient evidence from at-risk.

## Proposed default framework (NOT approved numeric values)
Leading: Discover attendance/conversion, Sneak Peek/serving conversion, group-interest→join, first-time kid/student returns, first-time welcome gifts, optional next step signals. Lagging: attendance vs plan, giving cadence, engagement level migration, membership/serving, baptisms. Do not blend incomparable units without transparent normalization/approved weighting.

## Change control
Save draft → preview historical impact (last 12/52 weeks) → publish with note
and effective date. Preserve previous versions and audit history. Results are
replayed deterministically for each date using the version effective then;
health history shows the effective version and change marker.

## Weekly triage
Health cards should explain `Current`, `Reference`, `Difference`, `Status`, `Reason`, `Data freshness`, `What changed`. AI can propose explanations but may not silently alter thresholds.
