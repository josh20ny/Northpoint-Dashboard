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

## Waumba Land, UpStreet, Transit and InsideOut

**Approved definition:** a ministry is healthy when Sunday attendance is stable
or growing, first-time visits are increasing, first-time people return, the
median time to a second visit is decreasing or no more than one week, and the
median time to regular attendance is decreasing. Regular attendance means at
least two Check-In Sundays within any three consecutive Sundays. The cadence
lives in a code-owned policy object, separate from the evaluator.

**First-time population:** count a person once, at their earliest eligible
attendee Check-In (regular or guest) across these four ministries in available
linked history. Check-Ins in other Northpoint ministries do not disqualify the
person. Aging from Waumba Land into UpStreet does not reset first-time status.
Later returns and regular-attendance evidence may use any linked Northpoint
PCO Check-In. Existing Phase 5 ministry-specific first-time series are
unchanged.

**Weekly comparisons:** use the latest completed Sunday. Compare attendance
averages across the latest four and preceding four Sundays, using every
available non-null total with `complete`, `verified` or `partial` quality. Each
window needs at least one reported Sunday; null/missing weeks are excluded, not
zero-filled. If a used total is partial, show the attendance result as
provisional and include the actual Sunday denominators. Stable/higher attendance
is Healthy; lower attendance is At Risk. Compare first-time counts across the
latest 13 weeks and preceding 13 weeks. More first-time people is Healthy,
fewer is At Risk, and equal is Watch. Each first-time side needs 10 people.

**Matched-age cohorts:** use consecutive 13-week first-time cohorts, each with
60 days of follow-up. A return is a PCO Check-In on a later calendar day. A
higher return share is Healthy, a lower share is At Risk, and an equal share is
Watch. Time-to-second is Healthy if the median improves or is no more than
seven days; it is At Risk only when the median worsens beyond seven days and
return share also falls; otherwise it is Watch. Time-to-regular measures the
median time to the two-of-three-Sundays pattern; shorter is Healthy, longer is
At Risk, equal is Watch. Each side needs at least 10 people and 3 conversions
for a timed status. Display available aggregate values below the floors but
mark the status Insufficient data.

**Overall status:** equal-weight majority across all five indicators: at least
three Healthy means Healthy; at least three At Risk means At Risk; otherwise
Watch. If any signal lacks evidence, the overall status is Insufficient data.
Incomplete source coverage or uncertain ministry attribution withholds affected
statuses. Relevant Check-In records awaiting review are excluded from health
calculations; their quality impact is limited to the routed ministry and Sunday
when those are known. Undated unresolved records remain unscoped. If the
remaining eligible evidence meets the approved coverage and sample-size
requirements, show the resulting statuses provisionally and warn that they may
change after review. The attendance comparison can use published partial totals
while those reviews remain open, and its status is provisional. The overall
status remains Insufficient data if any indicator still lacks evidence. The card
shows aggregate values, denominators, cohort dates and the health definition;
person keys and source record identifiers never leave the server.

The API keeps only the aggregate health result in a bounded, in-memory cache
for up to one week. Its key includes the completed week, attendance metrics,
Check-In run/publication, Groups snapshot, active mappings and review decisions,
so those changes trigger a fresh calculation. Person-linked facts are not
cached, and no database table or migration is added for this optimization.

## Connection

The approved definition is: “Connection is healthy when more people express
interest in a group, they join sooner, and active groups and distinct
participants grow year over year.”

- **Group interest:** count distinct linked people who submitted Planning
  Center form `1173343` in the latest 13 weeks and compare with the preceding
  13 weeks. Higher is Healthy, lower is At Risk, equal is Watch.
- **Time to join:** compare the median calendar days from each form submission
  to the first eligible PCO Groups membership `joined_at` in consecutive
  13-week submission cohorts. Give each submission the same 90-day follow-up.
  Each cohort side needs at least five interested people and three joins for
  status. Show the cohort sizes, joins and conversion shares.
- **Active groups and participants:** compare each measure at the latest
  completed Sunday with the same Sunday 52 weeks earlier. Higher is Healthy,
  lower is At Risk, equal is Watch. Participants are counted once across the
  eligible active Groups population.
- **Overall:** equal-weight majority; three or more Healthy means Healthy,
  three or more At Risk means At Risk, otherwise Watch. Any indicator without
  required source coverage or sample evidence makes the overall result
  Insufficient data.

The existing People sync fetches only the approved form's submission timestamp
and person relationship. It does not request answers or include Person profiles.
The calculation matches person identifiers only on the server and returns
aggregate evidence. Group history must contain a complete value at each exact
comparison Sunday; current snapshots do not establish past roster counts, and
nearby dates are not substituted. No new database table or migration is needed.
The code-owned policy stays separate from the evaluator for a future approved
adjustment source. The ministry card shows the definition, comparison windows,
evidence counts and status reasons.

## Phase 7 closeout

Phase 7 closed for development on December 14, 2026, with owner approval. The
approved scope and accepted evidence limits are recorded in the
[Phase 7 closeout](PHASE_7.md). The current policy set covers Service
Programming, Giving, Waumba Land, UpStreet, Transit, InsideOut, and Connection.
Shared and Guest Services teams are not separate health-score cards.

Do not infer health from existing KPIs or substitute nearby dates for missing
observations. A ministry without an approved code policy stays unscored; adding
new ministry health scope requires a separate decision. Age-based freshness,
production privacy/small-count policy, weekly report delivery, and production
release remain separate gates.
