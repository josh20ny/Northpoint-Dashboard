# Giving — Ministry Specification

Phase 5B closed for development on November 20, 2026. The [brief and closeout](../PHASE_5B.md) record the accepted display and source rules. Long-term measures remain in the roadmap.

## Questions the page must answer
What is happening this week? How does it compare to plan, 4-week trend and YoY? Where is ministry health improving or declining? Which measurable next step deserves attention?

## Requested information
General and restricted giving, fund trends, one-off to scheduled giving, first-time giver and cadence shifts; aggregate visualizations inspired by giving-flow dashboards.

## Sources and definitions

Use PCO Giving across its available history. The existing General Giving measure sums only eligible mapped General Giving designations. Keep all-fund receipts, refunds, recurring amounts and individual funds separate. Use matching accepted workbook periods for genuine gaps or for reconciliation. Historical counts of people require unit comparability before any join to current giving units. Donor details and individual signals are Admin-only.

## Phase 7 health definition and formula — approved

The owner-defined outcomes for healthy Giving are:

1. General Giving year-to-date and month-to-date dollars are higher than the
   corresponding prior-year and prior-month periods.
2. Month-to-date distinct people giving to General Giving are higher year over
   year and month over month.
3. First-time givers are increasing.
4. Average time from a first gift to a second gift is decreasing.
5. Average time from a first gift to setting up recurring giving is decreasing.

Each outcome has its own Healthy, Watch or At Risk status, plus one cumulative
Giving health status. Show aggregate results only; person-linked donor data
remains Admin-only.

Evaluate weekly through the latest completed Sunday. For MTD comparisons, use
the same elapsed days in each period and cap both sides to the shorter month.
Compare YTD dollars with the same calendar cutoff last year. Compare MTD
General Giving people and all-fund first-time givers with the matched prior
month and prior-year periods.

For the first three indicators, both comparisons improving means Healthy, both
worsening means At Risk, and mixed or flat means Watch.

For each timing signal, include average days among people who reached the
event and the cohort share reaching it as follow-up progresses. Do not impose a
fixed conversion deadline. Compare the latest three completed calendar-quarter
cohorts with the preceding three at the shortest common follow-up age. Each
quarter needs at least three first-time-giver units, and each three-quarter
comparison window needs at least three observed conversions; otherwise its
status is Insufficient data. Show available aggregate counts, rates and averages
below those floors, but do not invent an average when a window has no
conversions. For each timing signal, both a shorter average and higher
conversion share means Healthy; both a longer average and lower share means At
Risk; mixed or flat means Watch.

Group first-time givers by calendar quarter; this is a reporting group, not a
required conversion deadline. Recalculate weekly through the latest completed
Sunday; a new cohort enters when its quarter is complete.

First-time givers and second-gift timing use Northpoint-wide giving across all
funds, based on the established person/family first-recorded-gift definition.
The second gift may also be to any fund. For both timing indicators, calculate
calendar days from a unit's first recorded gift date to its event. Compare the
six complete calendar-quarter groups at their shortest common follow-up age.

Planning Center exposes recurring-donation schedule records with a person
relationship, status and `created_at`. The existing recurring-schedule measure
counts active schedules at scan time. For health timing, the owner selected the
first schedule created after a person's first gift, even if that schedule later
stops; current active schedules remain a separate snapshot measure.

The overall status uses an equal-weight majority: three or more Healthy means
Healthy; three or more At Risk means At Risk; otherwise Watch. If any indicator
lacks adequate evidence, the overall status is Insufficient data rather than a
partial score.

Health reads only validated Planning Center Giving publications and their
retained source history. Incomplete mapping, allocation, person/family linkage,
history or comparison-period coverage yields Insufficient data for the affected
indicator; unknown records are not counted as zero. Person-linked source facts
are processed on the server, and only aggregates and cohort quarters are returned.
An explicit no-person donation is an unassigned gift, not a failed sync. It is
excluded from individual first-time and timing cohorts; if it falls in a
General Giving people-comparison period, that distinct-people indicator is
Insufficient data because the person cannot be identified.

## Phase 5B display

On Home, show weekly General Giving dollars and distinct General Giving units, with the selected average, YoY and YTD actual/eight-week-average trend. In Giving detail, place General Giving dollars, General Giving units and Northpoint-wide first-time givers together in the lead area. General Giving units count each qualifying PCO person once per week; do not merge joint givers for this measure. Keep first-time/lapsed definitions separate. Retain Building, Care, Fuel campaigns and month-grain history in the appropriate detail sections. Remove redundant source labels and workbook-only current KPIs.

## Phase and acceptance
Phase 5B source and display requirements are implemented for development. See the closeout and verification notes in the [brief](../PHASE_5B.md). Longer-term measures still require their own definitions, mappings and acceptance.
