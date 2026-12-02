# Ministry Health Policies

Phase 7 defines health in plain language and implements one code-owned policy
per ministry after owner approval. The server evaluates approved policies
against published metrics and validated source facts; it does not mutate source
records. Formulas that need person-linked history calculate safe aggregates on
the server. The policy input is separate from the evaluator, leaving a clear
seam for a future approved Admin-adjustable policy source.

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

## Giving

**Approved outcomes:** General Giving MTD and YTD dollars, distinct General
Giving people MTD, Northpoint-wide first-time givers, average time from first
gift to second gift, and average time from first gift to recurring setup. Each
indicator has its own status and plain-language definition; the section also
shows the overall Giving status.

**Comparison periods:** evaluate through the latest completed Sunday. Match MTD
periods by elapsed days and cap both sides to the shorter month. Compare YTD
dollars with the same calendar cutoff last year. Compare General Giving people
and all-fund first-time givers with both the matched prior month and prior-year
period.

**Status mapping:** for dollars, people and first-time givers, both comparisons
improving means `Healthy`, both worsening means `At Risk`, and mixed or flat
means `Watch`. For the timing indicators, a shorter average and higher
conversion share by the same cohort age means `Healthy`; both worsening means
`At Risk`; mixed or flat means `Watch`.

**Timing cohorts:** group the established person/family first-time-giver units
by complete calendar quarter. Compare the latest three completed quarters with
the preceding three at their shortest common follow-up age. Show average
calendar days among converters, conversion share, matched age, quarter labels
and aggregate denominators. Each quarter needs at least three first-time-giver
units, and each three-quarter comparison window needs at least three observed
conversions to receive a status. Show available counts, rates and averages even
below those floors; when a window has no conversions, its average remains
unavailable and its status is Insufficient data. Recurring setup is the first
schedule created after the first gift, even if it later stops; active recurring
schedules remain a separate snapshot. Recalculate weekly through the latest
completed Sunday.

**Overall status:** equal-weight majority across the five indicators: three
or more `Healthy` means `Healthy`, three or more `At Risk` means `At Risk`,
otherwise `Watch`. If any indicator lacks adequate evidence, show
`Insufficient data` instead of scoring only the remaining indicators.

Use only a valid published Planning Center Giving source and retained PCO
history. Incomplete period coverage, allocations, person/family links or
history yields `Insufficient data` for the affected indicator. Process
person-linked facts on the server; return only aggregate values and cohort
quarters. An explicit no-person donation is an unassigned gift, not a failed sync:
it cannot be counted as an individual first-time giver or cohort event. If one
falls in a General Giving people-comparison period, that distinct-people
indicator is Insufficient data because the donor cannot be identified. The
health endpoint recalculates on each read at the latest completed Sunday; it
adds no snapshot table or scheduler.

## Remaining Phase 7 work

Repeat the plain-language definition, formula review, and readable card for
each remaining ministry. Do not infer thresholds or health from a ministry's
existing KPIs. Giving's formula and card are implemented for owner review;
Phase 7 remains open until all ministry policies are reviewed.
Age-based freshness, production privacy/small-count policy, and report delivery
remain separate gates.
