# Metric Registry — functional contract

**Statuses:** APPROVED = explicit concept; DRAFT = candidate calculation; TBD = clarification required. Do not deploy a DRAFT as church-authoritative without owner signoff.

## Time and comparison
- Weekly boundary: Mon 00:00 through Sun 23:59:59.999 `America/Chicago`, label by Sunday date (APPROVED).
- Phase 5B weekly comparisons use complete observations in a trailing calendar-week window ending at the reporting anchor. Default four weeks, adjustable from 1 to 52. Expose the actual recorded denominator. Each YTD mini-chart uses a separate fixed eight-week average.
- Rolling month: previous calendar-month-length interval relative to today, or 30 days? **TBD**; show both available options until signed off.
- Phase 5B YoY follows the same numbered Sunday in the previous year. Match metric, population, scope and unit. An unmatched 53rd Sunday or missing baseline has no comparable value. A zero baseline has no percentage. Monthly and future forecast policies are separate.
- Missing, delayed or partial weeks: `quality_status` and denominator; do not display as zero except for the owner-confirmed attendance rule below.

## Attendance
### Phase 4 approved count and missingness rules
- Adult count: people seated in the auditorium attending that service, excluding
  volunteers and people on stage. Service sums are not deduplicated unique people.
- Manual saves take effect immediately; corrections retain previous revisions.
- April 12, 19, 26 and May 3, 2026 are online-only/unrecorded, not measured zero.
  Intentionally off Sundays are also unrecorded; do not invent their dates.
  These exceptions supersede the blanket historical blank-to-zero interpretation.
- January 25, 2026 retains the explicitly confirmed zero and ice-storm context.
- Full Sunday actuals require both configured adult source slots; a single known
  service produces only a labelled subtotal. Unrecorded/invalidated/future values
  never become full totals.
- The owner approved the adult window and ordinal-Sunday comparator on November 9. Phase 5B puts the control beside the metric and reuses this convention for comparable weekly measures.

### Owner-confirmed legacy review names (2026-11-07)
- `SPD!F` → `adult_service_1`.
- `SPD!I` → `adult_service_2`.
- The review's former `diagnostic_sum` → `adult_services_total`
  (`adult_service_1 + adult_service_2`, after applying the owner-confirmed
  attendance date rule below).

These are approved source/review names for the selected workbook, not publication
or weekly-value approval. They do not approve `SPD!L`/`Dash!C` semantics, unique
attendee interpretation, ministry/time mappings or the draft canonical metrics
below. See `DECISIONS.md`.

### Owner-confirmed attendance date rule
- Past blank/zero attendance inputs mean zero attendance: no service or cancelled service.
- Future blank/zero entries are not yet recorded; exclude them from actuals.
- For a historical snapshot use its confirmed as-of date, not today's date,
  so old exports do not gradually turn future placeholders into zeroes.
- The offline adult review uses matching SPD/Dash dates and 2026-11-07 as its
  inclusive historical cutoff. Original F/I values remain separate.
- Missing formula caches, spreadsheet errors, invalid values and unconfirmed
  dates remain unresolved; this rule does not apply to other numeric measures.

### Canonical definitions
- `adult_in_person_attendance`: sum of auditorium per-service headcounts for Sunday under the Phase 4 definition; aggregate observations are marked as such. Manual entry is approved without an approval queue; historical source authority/promotion remains explicit and separate.
- `adult_online_connections`: raw source-defined live Sunday connections; distinct from estimated persons (DRAFT).
- `adult_total_engagement`: historical `in_person + online_connections * multiplier`; preserve as *legacy-defined* metric, with effective-dated multiplier, and do not call it unique attendees (DRAFT).
- Child/student attendance uses Sunday PCO Check-Ins, approved room/service routes and existing review decisions. Publish service counts and a separately deduplicated ministry Sunday total. Historical aggregate headcounts cannot establish distinct people or room splits.
- First-time check-ins use the first known eligible visit to that ministry across available PCO history. Publish service splits and a distinct Sunday total. Record the earliest reliable coverage and unresolved service attribution. See [Phase 5B](PHASE_5B.md).
- Return 2nd/3rd: percent of first-timers with 2nd/3rd distinct-day visit within a configurable observation window; report cohort maturity and median/mean lag; exact window **TBD**.
- Capacity utilization = observed attendance / effective capacity. Historical capacities vary by venue and service.

## Four engagement dimensions (APPROVED structure)
For a person/household-defined evaluation period at time T:
1. GIVING: qualifies as current giving under configurable cadence/recency policy **TBD**.
2. SERVING: qualifies as current volunteering/serving under configurable activity window **TBD**.
3. GROUP: qualifies as in a group under membership and/or attendance rules **TBD**.
4. KIDS/STUDENTS: user's child/student regularly checking in; household relationship and regularity rule **TBD**.
`engagement_count = SUM(boolean qualifying dimensions)` ONLY WHEN inputs are known. `Engaged N = at least N dimensions`, N=1..4, per user definition; **these are cumulative, not mutually exclusive**. Also offer mutually exclusive `exactly N` cohorts clearly labeled. Define eligible population/denominator, household linkage, no-kid households, kids aging out, privacy and incomplete sources before treating these as authoritative. Display unknown/not-evaluable separately. Do not penalize a person for lacking children without explicit product decision.

## Giving
General Giving uses the approved fund designations on qualifying received gifts, dated in Chicago. Keep all-fund receipts, refunds, Fuel campaigns and recurring schedules distinct. Phase 5B adds total distinct giving units that gave in the reporting week. Count repeated gifts once per unit using the applicable PCO joint-giver policy. First-time and lapsed units remain separate measures. Staff and Leadership see broad aggregates. Donor identity, transactions and person-linked signals are Admin-only. See [Giving](specs/GIVING.md) and [decisions](DECISIONS.md) for existing definitions and production privacy gates.

## Connection

Count eligible active groups and distinct active participants from dated PCO Groups evidence. Multiple memberships for one person may increase membership count, but count the person once. Report meeting attendance from explicit attended event/person pairs at eligible ended, non-cancelled meetings in the approved Groups category. Coach and leader counts need evidence of the respective role. The workbook series identified in the walkthrough describes active participants, even though its historical label says attendance. See [Connection](specs/CONNECTION.md).

## Leading indicators / next steps
`Discover attendance → first subsequent qualified next step`; `Sneak Peek → first serving`; `group interest → join`; kid/student visit → return; signup → baptism (only if completion data available). Track cohort n, converted n, window, median lag, uncensored rate, source coverage. Correlations are exploratory and do not imply causation. First-time gifts (welcome gifts vs money donations) must be disambiguated.

## Scorecards
Current workbook mixes numerical 1–4 evaluations and student 'Double/Triple/Homerun' labels. Store raw original response/rubric and versioned mapped numeric value only where approved. Weighted average must record source and missing-response rules. Volunteer evaluation averages should not be represented as raw individual survey scores when only aggregates exist.

## Health

Phase 7 now uses code-defined ministry policies, approved one ministry at a
time. The server evaluates policies against published metrics and validated
source facts without mutating source records. The evaluator accepts its policy
separately so a future approved user-adjustable source can reuse it. Admin rule
editing, preview and publishing are paused.
The Administration page no longer includes the old editor; development rule
records were removed while the schema/API remain dormant for a future rebuild.
Ministries without an approved code policy remain unscored.

### Giving — formula approved; implementation ready for review

The owner wants separate signals for General Giving dollars (YTD and MTD),
distinct General Giving people (MTD, month over month and year over year),
first-time giver counts, average days from first to second gift, and average
days from first gift to recurring setup. The Giving card displays each signal's
Healthy, Watch, At Risk or Insufficient data status alongside one cumulative
Giving health status. The precise comparison rules are recorded in [the Giving specification](specs/GIVING.md)
and the [decision log](DECISIONS.md#phase-7-giving-health-formula--2026-12-02).

The existing first-time giver definition is Northpoint-wide, based on the
first recorded gift for the established person/family unit; it is not limited
to General Giving. The time-to-event measures must use comparable, sufficiently
mature cohorts and show their denominators. The owner approved reporting both
average days and cohort conversion share as follow-up progresses, without a
fixed 90- or 180-day goal deadline. Compare cohorts at equivalent ages. PCO
recurring-donation records include a person link, status and `created_at`;
the timing event is first schedule creation after the first gift, whether or
not the schedule remains active. Current active schedule count remains a
separate snapshot. Group first-time givers by complete calendar quarter.
Calculate from person-linked source history only on the server and expose
aggregate results only. Each quarter needs at least three first-time-giver
units, and each three-quarter comparison window needs at least three observed
conversions to receive a timing status. Show available counts, rates and
averages even below those floors; an average remains unavailable if there are
no observed conversions. Compare the latest three completed quarters with the
preceding three at equivalent ages since first gift.

Evaluate weekly through the latest completed Sunday using matched elapsed
periods; for MTD, cap both periods to the shorter month. YTD dollars use the
same calendar cutoff last year. The status direction and cohort rules are
owner-approved in the Giving specification.

The overall status uses an equal-weight majority across the five indicators:
three or more Healthy is Healthy, three or more At Risk is At Risk, otherwise
Watch. If any indicator lacks sufficient evidence, the overall status is
Insufficient data rather than a partial score. Health uses validated Planning
Center Giving publications and retained PCO history. Incomplete mapping,
allocation, person/family links or period coverage yields Insufficient data for
the affected signal; unknown records are not counted as zero. Person-linked
source facts remain server-side; only aggregates and cohort quarters are returned.

### Service Programming — approved

“The Service Programming Division is healthy when adult Sunday attendance is
trending upward over time and is consistently growing year over year.”

- **Recent momentum:** compare the average of the latest four completed Sunday
  adult totals with the average of the preceding four calendar Sundays. Each
  window needs at least three complete totals. A higher average is positive, a
  lower average is negative, and an equal average is neutral.
- **Year over year:** compare the latest four same-numbered Sundays with the
  prior-year observations. At least three matched weeks must be positive and
  the matched-week average must be higher for a positive signal. Use the same
  three-of-four test and a lower matched average for a negative signal.
- **Status:** both signals positive = `healthy`; both negative = `at_risk`;
  mixed or neutral = `watch`. If either signal lacks enough evidence, use
  `insufficient_data`, not a performance status.
- Complete adult totals require both service slots. Missing, partial,
  unrecorded, invalidated and conflicting observations are never zero-filled.
  The accepted prior-year aggregate may fill a genuine baseline gap only through
  the existing authenticated aggregate reference and never exposes workbook
  lineage to staff.
- The API calculates the latest status on read, so new weekly attendance
  updates flow into the next dashboard refresh without a stored health snapshot
  or separate scheduler.

The rule and its denominators are displayed together, with the plain-language
definition beneath the card. Ministries without an approved policy stay
unscored. Age-based freshness thresholds,
production privacy/small-count policy, and weekly report delivery remain
separate open decisions.

### Waumba Land, UpStreet, Transit and InsideOut — shared definition approved

The owner's shared meaning is: “A ministry is healthy when Sunday attendance
is stable or growing, first-time visits are increasing, first-time people are
returning, and the length of time between a first visit and a second visit is
decreasing or steady at 1. Also, the length of time between a first-time visit
and becoming a regular attender is decreasing.” The owner clarified that “1”
means one week and that regular attendance means two of every three Sundays;
keep that cadence easy to adjust in code.

For Phase 7 health only, first-time means the earliest eligible attendee
Check-In (regular or guest) across these four ministries in available history,
attributed once to the ministry of that first visit. A Check-In in another
Northpoint ministry does not disqualify someone, and aging from Waumba Land
into UpStreet does not reset first-time status. Later return and
regular-attendance visits may use any linked Northpoint PCO Check-In. This
does not redefine existing Phase 5 ministry-specific first-time series.

The owner approved and the code implements this shared policy independently for
each of the four ministries:

- Compare the latest four Sunday totals with the preceding four-week average,
  using all available non-null `complete`, `verified` or `partial` totals. Each
  window needs at least one reported Sunday; missing/null weeks are excluded,
  not zero-filled. If partial totals are used, mark the status provisional, show
  the actual denominators and warn that it may change after review. Stable or
  higher is Healthy; lower is At Risk.
- Compare first-time people in the latest 13 weeks with the preceding 13 weeks.
  Higher is Healthy, lower is At Risk, equal is Watch. Require at least 10
  first-time people on each side.
- Compare consecutive 13-week first-time cohorts after the same 60-day
  follow-up. A return is a linked PCO Check-In on a later calendar day. Higher
  return share is Healthy, lower is At Risk, equal is Watch.
- For time to a second visit, a median that improves or is no more than seven
  days is Healthy. A worsening median above seven days is At Risk only when
  return share also falls; otherwise it is Watch. For time to regular
  attendance, compare the first point at which someone attends at least two of
  any three consecutive Sundays; a shorter median is Healthy, a longer median
  At Risk, and an unchanged median Watch.
- Each timed cohort side needs at least 10 people and 3 conversions. Show
  available aggregates below those floors but mark the status Insufficient data.
  Incomplete history, unresolved Check-In reviews or uncertain ministry
  attribution also withhold the affected statuses; never count unknown as zero.
- The equal-weight composite is Healthy with at least three Healthy indicators,
  At Risk with at least three At Risk indicators, otherwise Watch. If any
  indicator is Insufficient data, the overall result is Insufficient data.

Recalculate weekly through the latest completed Sunday. The code-owned policy is
separate from its evaluator so a future approved user-adjustable policy source
can be added without replacing the formula. Display the definition beneath the
health summary, with readable current/reference values and cohort counts in the
existing site style. Person-level Check-In data stays server-side.

### Connection — formula approved; implemented for owner review

Connection health has four equal-weight indicators: distinct people submitting
the approved PCO group-interest form (1173343) in the latest 13 weeks versus the
preceding 13 weeks; median time from submission to an eligible membership
`joined_at`; active group count; and distinct active group participants.
Time-to-join compares consecutive 13-week cohorts at the same 90-day follow-up
age and needs at least five interested people and three joins per cohort.
Group counts and participants compare the latest completed Sunday with the same
Sunday 52 weeks earlier. Only complete, comparable snapshots at those exact
dates count; do not fill a missing date from a nearby week or infer past roster
membership from a current PCO snapshot. Each signal maps higher/lower/equal to
Healthy/At Risk/Watch (shorter/longer/equal for time-to-join). The equal-weight
composite needs at least three Healthy or three At Risk signals; otherwise it is
Watch, and any missing signal makes the composite Insufficient data.

The People source requests submission timestamps and person linkage only, never
form answers or full Person resources. Person-key matching and membership
matching stay on the server; the API returns aggregate values, denominators and
conversion shares. The policy is code-defined and separated from its evaluator
for a future approved adjustable source. See the
[Connection specification](specs/CONNECTION.md) and the
[approved decision](DECISIONS.md#phase-7-connection-health-formula--2026-12-06).
The scheduled People sync now includes the form submission endpoint; a
completed People run after this change and complete Groups data are required
before the first reliable weekly result can be calculated.

For the active-group count, the owner approved complete workbook group-count
values only when the stored Sunday, matching year, `all` scope and `groups`
unit match the comparison date. PCO remains preferred when its source snapshot
was observed on that exact Sunday in `America/Chicago`; a later report-week
label is not a substitute for the observation date. The exact 2025-12-07
workbook count is 76. The currently published 2026-12-06 PCO group metrics
were sourced on December 1, so they are excluded from this exact-Sunday health
comparison. A Groups sync completed December 7, but it cannot reconstruct the
December 6 roster. The group snapshot indicators therefore remain Insufficient
until exact Sunday evidence is available. See the
[approved fallback decision](DECISIONS.md#connection-exact-group-count-workbook-fallback--2026-12-08).

## Forecast
Actual vs target vs statistical forecast shown independently. Always expose model and training window, uncertainty bands, errors and 'forecast vs target' comparisons. See `FORECASTING.md`.

## Source selection

Apply [the Phase 5B selection table](PHASE_5B.md#source-selection) before comparisons, charts and exports. Keep observed zero, partial, unavailable and stale distinct. The accepted workbook supports reconciliation and comparable gaps. Adult auditorium headcounts are the established manual exception.

## Data contract for every measure
`metric_slug, title, value, unit, grain, period_start, period_end, timezone, ministry, filters, definition_version, source_refs, last_updated_at, completeness, quality_status, target, comparable_prior, comparison_policy, lineage`.
