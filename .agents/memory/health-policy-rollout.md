---
name: Ministry health policy rollout
description: Owner-approved Phase 7 rule approach and ministry-specific health definitions.
---

Phase 7 health policies are code-defined and reviewed one ministry at a time.
Keep a future user-adjustable policy source separate from the evaluator, but do
not apply saved Admin rules or allow edits while the policies are being approved.
The old Admin editor was removed and development rule rows were cleared by the
owner; keep the table/API dormant for a later rebuild. Do not change production
data or drop the schema. Do not score ministries until their own definition and
formula are approved. Phase 7 stays open until the remaining ministries are reviewed.

Service Programming's approved definition is: “The Service Programming
Division is healthy when adult Sunday attendance is trending upward over time
and is consistently growing year over year.” Recent momentum compares the
latest four complete Sunday totals with the preceding four-week average, with
at least three complete weeks in each window. Year-over-year requires at least
three of the latest four same-numbered Sundays to move in the same direction,
and the matched average must confirm it. Both signals positive means Healthy;
both negative means At Risk; mixed or neutral means Watch. Insufficient
evidence is separate from performance.

**Why:** The owner wants readable, ministry-specific meaning and formulas before
Phase 7 closes, with the option to reintroduce user adjustments later.

**How to apply:** Define and review each ministry in plain language before
implementing its server-owned weekly calculation and UI. Preserve missingness,
denominators, and data quality; never fill unknown weeks with zero.

The owner defined a shared desired outcome for Waumba Land, UpStreet, Transit,
and InsideOut, scored separately per ministry: Sunday attendance is stable or
growing; first-time visits increase; first-time people return; time from first
to second visit decreases or stays at one week; and time from first visit to
regular attendance decreases. “Regular” currently means attending two of every
three Sundays. For Phase 7 health, first-time means the person's earliest
Check-In across these four ministries in available history; prior Check-Ins in
other ministries do not disqualify them, and aging from Waumba Land into
UpStreet does not reset it. Keep that cadence easy to change later in code.
After that first event, any PCO Check-In anywhere at Northpoint counts as a
return and toward regular attendance, regardless of ministry.
Formula details and evidence floors still require approval.

**Why:** The owner said these four ministries use the same health definition
and asked for the attendance cadence to be adjustable later.

**How to apply:** Count a first-time event once across the four selected
ministries and attribute it to that first ministry. Score each ministry's
attendance separately. Count later return and regular-attendance visits across
any Northpoint PCO Check-In ministry. Return aggregate measures only, preserve
unknown/partial data, and keep the current policy code defined with a future
adjustment seam rather than an Admin editor.

The owner-defined Giving health outcomes are: General Giving MTD/YTD dollars,
MTD distinct General Giving givers, first-time giver growth, decreasing average
time from first to second gift, and decreasing average time from first gift to
recurring setup. Each needs its own Healthy/Watch/At Risk status plus a
cumulative status. Weekly evaluation uses matched elapsed periods and the
latest completed Sunday. MTD periods cap to the shorter month; YTD dollars use
the same calendar cutoff last year. First-time counts and second-gift timing
use the Northpoint-wide all-fund first-recorded-gift definition.

The owner confirmed that first-time giver counts and second-gift timing use the
existing Northpoint-wide first-recorded-gift definition across all funds; the
second gift may be to any fund. Timing cohorts use complete calendar quarters,
comparing the latest three completed quarters with the preceding three at the
shortest common follow-up age. Require at least three first-time-giver units in
each quarter and three observed conversions across each three-quarter
comparison window. Both a shorter average and higher conversion share means
Healthy; both worsening means At Risk; mixed or flat means Watch. The overall
score is an equal-weight majority: three or more Healthy means Healthy, three
or more At Risk means At Risk, otherwise Watch. The composite is Insufficient
data unless all five indicators have adequate evidence.

**Why:** The owner explicitly described these five Giving outcomes, asked for a
separate indicator for each plus an overall cumulative health result, and
selected matched elapsed periods to preserve weekly updates.

**How to apply:** Keep donor identities and person-linked results Admin-only.
For time-to-event indicators, report average days and cohort conversion share
together, with denominators; compare equal-age cohorts and do not impose a
fixed goal deadline. Count recurring setup at the first schedule creation after
the first gift, even if it later stops; show current active schedule count
separately.

The owner approved Connection health as four equal-weight indicators: distinct
people submitting PCO group-interest form 1173343 in the latest 13 weeks versus
the preceding 13 weeks; median days from submission to the first eligible
Groups membership `joined_at`; active group count; and distinct active group
participants. Time-to-join compares consecutive 13-week cohorts with the same
90-day follow-up and needs at least five interested people and three joins per
side. Group totals compare the latest completed Sunday with the same Sunday 52
weeks earlier. Higher counts/shorter timing mean Healthy; lower counts/longer
timing mean At Risk; equal means Watch. The 3-of-4 composite is Insufficient
data if any indicator lacks evidence. The form source must never request
answers or return person-linked values. The owner explicitly approved matching
Person IDs between People Forms and Groups for this metric only; do not infer a
general cross-product identity policy. Use exact, complete group snapshots;
current rosters cannot establish prior counts.

**Why:** The owner wants interest, joining progression and group/population
growth measured while retaining a future adjustment seam without an active
Admin editor.

**How to apply:** Keep matching and evaluation server-side, return aggregates
with evidence counts, fail closed on incomplete coverage, and refresh through
the latest completed Sunday.
