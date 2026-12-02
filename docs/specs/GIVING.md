# Giving — Ministry Specification

Phase 5B closed for development on November 20, 2026. The [brief and closeout](../PHASE_5B.md) record the accepted display and source rules. Long-term measures remain in the roadmap.

## Questions the page must answer
What is happening this week? How does it compare to plan, 4-week trend and YoY? Where is ministry health improving or declining? Which measurable next step deserves attention?

## Requested information
General and restricted giving, fund trends, one-off to scheduled giving, first-time giver and cadence shifts; aggregate visualizations inspired by giving-flow dashboards.

## Sources and definitions

Use PCO Giving across its available history. The existing General Giving measure sums only eligible mapped General Giving designations. Keep all-fund receipts, refunds, recurring amounts and individual funds separate. Use matching accepted workbook periods for genuine gaps or for reconciliation. Historical counts of people require unit comparability before any join to current giving units. Donor details and individual signals are Admin-only.

## Phase 7 health definition — approved; formulas pending

The owner-defined outcomes for healthy Giving are:

1. General Giving year-to-date and month-to-date dollars are higher than the
   corresponding prior-year and prior-month periods.
2. Month-to-date distinct people giving to General Giving are higher year over
   year and month over month.
3. First-time givers are increasing.
4. Average time from a first gift to a second gift is decreasing.
5. Average time from a first gift to setting up recurring giving is decreasing.

Each outcome should have its own Healthy, Watch or At Risk status, plus one
cumulative Giving health status. Exact period pairings, direction thresholds,
cohort maturity and minimum evidence are not approved yet.
Show aggregate results only; this definition does not authorize exposing
person-linked donor data.

The owner selected an equal-weight majority for the aggregate: three or more
Healthy indicators means Healthy; three or more At Risk indicators means At
Risk; otherwise the aggregate is Watch. Handling of unsupported indicators
is Insufficient data: do not score the composite unless all five indicators
have adequate evidence.

The owner selected matched elapsed periods for weekly evaluation through the
latest completed Sunday. Compare only the same amount of elapsed time in each
prior period; exact pairings for each signal still need confirmation.

For each timing signal, include average days among people who reached the
event and the cohort share reaching it as follow-up progresses. Do not impose a
90- or 180-day target deadline; compare cohorts at equivalent ages so newer
cohorts are not unfairly compared with older ones. Use the latest three
eligible monthly cohorts versus the preceding three at matched ages. A timing
cohort needs at least five first-time givers and at least five observed
conversions to score; otherwise its indicator is Insufficient data.

Group first-time givers by calendar month. This is a reporting group, not a
required conversion deadline.

First-time givers and second-gift timing use Northpoint-wide giving across all
funds, based on the established person/family first-recorded-gift definition.
The second gift may also be to any fund.

Planning Center exposes recurring-donation schedule records with a person
relationship, status and `created_at`. The existing recurring-schedule measure
counts active schedules at scan time. For health timing, the owner selected the
first schedule created after a person's first gift, even if that schedule later
stops; current active schedules remain a separate snapshot measure.

## Phase 5B display

On Home, show weekly General Giving dollars and distinct General Giving units, with the selected average, YoY and YTD actual/eight-week-average trend. In Giving detail, place General Giving dollars, General Giving units and Northpoint-wide first-time givers together in the lead area. General Giving units count each qualifying PCO person once per week; do not merge joint givers for this measure. Keep first-time/lapsed definitions separate. Retain Building, Care, Fuel campaigns and month-grain history in the appropriate detail sections. Remove redundant source labels and workbook-only current KPIs.

## Phase and acceptance
Phase 5B source and display requirements are implemented for development. See the closeout and verification notes in the [brief](../PHASE_5B.md). Longer-term measures still require their own definitions, mappings and acceptance.
