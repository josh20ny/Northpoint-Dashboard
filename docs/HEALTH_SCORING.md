# Ministry Health Policies

Phase 7 defines health in plain language and implements one code-owned policy
per ministry after owner approval. The server evaluates approved policies from
existing aggregate observations; it does not create or change the underlying
metric. The policy input is separate from the evaluator, leaving a clear seam
for a future approved Admin-adjustable policy source.

The old versioned database registry remains as a future rebuild seam, but its
editing, preview and publishing flows are paused. The old editor is removed
from the Administration page, and the development rule rows were deleted at
the owner's request. Production data and the database schema were not changed.
A ministry without an approved code policy remains unscored.

## Service Programming

**Approved definition:** “The Service Programming Division is healthy when
adult Sunday attendance is trending upward over time and is consistently
growing year over year.”

**Recent momentum:** calculate the average of the latest four completed Sunday
adult totals and compare it with the average of the preceding four calendar
Sundays. Require at least three complete Sundays in each window. Higher is
positive, lower is negative, and equal is neutral.

**Year-over-year growth:** compare the latest four Sundays with the same-numbered
Sundays in the prior year. Require at least three comparable weeks. A positive
signal needs at least three of those weeks above last year and a higher
matched-week average. A negative signal applies the same test symmetrically:
at least three below and a lower average.

**Status mapping:** both indicators positive is `Healthy` (green); both
negative is `At Risk` (red); mixed or neutral is `Watch` (yellow). If either
indicator lacks enough evidence, show `Not enough data`, not a performance
status.

Only complete adult totals with both service counts enter recent averages.
Missing, partial, unrecorded, invalidated or conflicting values are not zero.
When prior-year source records are absent, the authenticated, aggregate-only
attendance reference may supply the accepted historical total. Existing
recorded baselines take precedence; partial or invalidated baselines do not
fall back to workbook data.

The endpoint calculates from the latest available observations on every read.
The existing query refresh behavior picks up weekly attendance updates; no
health snapshot table or new scheduler is introduced. Cards display both
comparisons, their actual denominators, an understandable status reason, and
the definition under the section.

## Remaining Phase 7 work

Repeat the plain-language definition, formula review, and readable card for
each remaining ministry. Do not infer thresholds or health from a ministry's
existing KPIs. Phase 7 remains open until these ministry policies are reviewed.
Age-based freshness, production privacy/small-count policy, and report delivery
remain separate gates.
