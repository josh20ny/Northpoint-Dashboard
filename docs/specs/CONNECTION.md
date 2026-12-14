# Connection / Groups & Guest Services — Ministry Specification

Phase 5B closed for development on November 20, 2026. The [brief and closeout](../PHASE_5B.md) record the accepted display, source rules and known history limits. Long-term measures remain in the roadmap.

## Owner-confirmed PCO attendance rule

Connection group meeting attendance includes only explicit attended records for
non-cancelled, ended events whose group is in the PCO **Groups** category.
Membership, RSVP, student ministry categories, leader categories, Teams and
uncategorized groups do not count toward this measure unless separately
approved. Attendance is deduplicated by event/person pair.

## Questions the page must answer
What is happening this week? How does it compare to plan, 4-week trend and YoY? Where is ministry health improving or declining? Which measurable next step deserves attention?

## Requested information
Number of groups, group attendance, group leaders/coaches, guest services volunteers, Discover Northpoint, Sneak Peek and group interest-to-join progression.

## Sources and definitions

Use dated PCO Groups evidence for eligible active groups, distinct participants and roles. Count a member in two active groups once in the participant total. Distinguish member records, distinct people, leaders, coaches and checked meeting attendances. Use the actual observation date and show unavailable when a Sunday snapshot cannot be supported. Josh identified the historical “Total group attendance” display as active participants. Validate its exact source mapping before using a comparable gap fill.

## Phase 7 health — approved

Connection is healthy when more people express interest in a group, they join
sooner, and active groups and distinct participants grow year over year.

- Count distinct people on the approved PCO group-interest form (ID `1173343`)
  in the latest 13 weeks versus the preceding 13 weeks.
- Compare median calendar days from form submission to the first eligible
  Groups membership `joined_at` across consecutive 13-week cohorts, each with
  the same 90-day follow-up. Each cohort requires at least five interested
  people and three joins for status; show cohort size, joins and conversion
  share.
- Compare active group count and distinct participants on the latest completed
  Sunday with the same Sunday 52 weeks earlier. A complete value at each exact
  Sunday is required; no nearby-date substitution or reconstructed historical
  roster.
- Use a complete accepted workbook group-count value only when its stored
  Sunday, year, `all` scope and `groups` unit match the exact comparison date.
  Prefer a complete PCO snapshot observed on that exact Sunday in
  `America/Chicago`; the report-week label alone does not establish the snapshot
  date.
- Higher counts are Healthy, lower counts At Risk and equal counts Watch.
  Shorter time to join is Healthy, longer is At Risk and unchanged is Watch.
  The equal-weight composite uses three-of-four majority; any indicator without
  required evidence makes overall health Insufficient data.

The People sync requests submission timestamps and the person relationship
only. It does not request form answers or include Person profiles. Matching is
server-side and only aggregate results are returned. Complete People and Groups
syncs support time-to-join evidence; exact-Sunday group comparisons still
require observations from those Sundays. See the [formula decision](../DECISIONS.md#phase-7-connection-health-formula--2026-12-06)
and [approved workbook fallback](../DECISIONS.md#connection-exact-group-count-workbook-fallback--2026-12-08).

## Phase 5B display

Order the page as Group attendance, Guest Services teams, then Health metrics. Show active people, active groups and reported meeting attendance. The date-filtered history table includes active leaders, members, groups, coaches where evidenced, and reported meeting attendance. Keep LU weekly and Safety separate. Display Kids’ Check-In on Connection as a separately labeled shared team. Leave workbook duplicates, church-wide volunteer totals and “All services” labels off this page. The Home card leads with active participants and gives meeting attendance as context.

## Phase and acceptance
Phase 5B source and display requirements are implemented for development. See the closeout and verification notes in the [brief](../PHASE_5B.md). Phase 7 health follows the approved policy above; coach and other interest measures still require separate definitions and acceptance.
