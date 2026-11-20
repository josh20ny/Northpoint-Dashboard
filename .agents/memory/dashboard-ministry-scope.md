---
name: Church-wide dashboard and ministry detail scope
description: Owner's required previous-Sunday overview and per-ministry attendance/KPI drilldowns.
---

The main dashboard shows the previous completed Sunday across ministries. The owner selected a concise headline, supporting numbers, YTD chart and comparisons for each implemented card in [Phase 5B](../../docs/PHASE_5B.md). Detailed KPIs belong on the ministry page.
Under Ministries, each detail page shows its selected attendance and supporting measures. The ministry specifications describe additional KPIs for later phases.

Show a YoY percentage for partial numeric comparisons when both periods have reported values and the prior value is nonzero, but visibly mark the percentage **Partial**. Missing values and zero baselines have no percentage.

**Why:** The owner chose to show a directional percentage while making incomplete counts explicit rather than presenting them as complete totals.

**How to apply:** Keep comparison math server-side, retain the partial status in the API and UI, and never convert a partial or missing count into a complete value.

**Why:** The owner explicitly clarified the intended product scope; the
adult-only Phase 4 delivery is not the finished dashboard.

**How to apply:** Scope subsequent phases against both the church-wide overview
and each ministry detail page. Do not treat adult attendance as the complete
attendance requirement or invent metrics before their source/definitions are
validated.

Keep planning-week dates distinct from attendance snapshot dates.

**Why:** The shared planning calendar can name the upcoming Sunday while the
owner's dashboard snapshot requires the previous completed Sunday. Mixing them
made otherwise correct attendance figures appear labelled for the wrong week.

**How to apply:** Use the metric's explicit attendance period for snapshot
headings/context. Do not substitute a planning-week date when attendance data
is loading or unavailable.

Attendance details and entry belong inside each ministry page, not on a separate
Attendance tab. Adult attendance belongs in Service Programming alongside the
other SPD KPIs.

**Why:** The owner explicitly corrected the separate Attendance navigation and
page structure.

**How to apply:** Keep the main dashboard as the cross-ministry snapshot, link
its metrics to the relevant ministry, and keep detailed history/entry with that
ministry's other metrics. Legacy attendance links may redirect to Service
Programming; do not reintroduce a standalone Attendance navigation item.

Phase 5B supersedes the original generic hierarchy. Service Programming promotes attendance history and moves serving history down. Kids/students put first-time check-ins directly below attendance. Connection displays Group attendance, Guest Services teams, then Health metrics. Put working controls alongside the number or table they affect. Keep genuine source issues and evidence available to the right role.

Connection participant totals use the owner-approved eligible Groups mapping. Count each person once across active, non-archived mapped groups. Do not substitute RSVPs, meeting attendance or an unfiltered roster count.

**Why:** The owner selected the mapped eligible-group population for this measure.

**How to apply:** Use the effective Groups mapping and the observed roster snapshot date; keep participants distinct from membership records and attended meetings.

For child/student attendance, use Sunday PCO Check-Ins as the source of truth.
Waumba Land and UpStreet use mapped Check-Ins locations per service; Transit
and InsideOut use service check-ins matched to students' Groups records.
Double check-ins, missing person profiles, duplicate check-ins and duplicate
profiles are quality-review cases; do not silently treat every source row as a
distinct attendee.

**Why:** The owner clarified the ministry-specific attendance workflow and
called out these data-quality exceptions.

**How to apply:** Preserve the PCO service/location and Groups relationships
when calculating attendance. Deduplicate rechecks only when the same PCO person
identifier establishes the match; do not guess that different profile IDs are
the same person.

Transit/InsideOut Groups matching is for ministry classification only; do not
publish group-level totals or person-level data from this join.

**Why:** The owner explicitly chose ministry classification as the Groups match
output.

**How to apply:** Map Groups to a ministry and use membership only to classify
service Check-Ins. Keep the published result aggregate-only.

The PCO **Transit Leaders** and **InsideOut Leaders** categories contain both
students and volunteers, not adult volunteers exclusively.

**Why:** The owner explicitly confirmed “Both students and volunteers.”

**How to apply:** Do not discard a whole category because its name says
“Leaders.” Preserve individual membership roles and Check-In kinds when
distinguishing student attendance from volunteer activity.

Use confirmed service-time routes for student ministry attendance. Students
without Groups assignments still count in their clearly routed ministry's
Check-In attendance, but remain uncounted in group splits.

**Why:** The owner clarified that group assignments may not happen until future
weeks and must not prevent counting current Check-In attendance.

**How to apply:** Use the unique student ministry routed to the actual service,
excluding mapped children's-room attendance. Use eligible memberships to resolve
shared student routes; leave genuinely ambiguous cases unresolved. Never invent
a group membership or backfill a group split merely because someone attended.

The owner identified **Normal Service Times** as the Check-Ins event for weekly
ministry attendance and supplied its active location hierarchy as mapping
evidence. Handle the source-ID lookup and mapping entry for the owner rather
than requiring them to enter the mappings manually in Admin.

**Why:** The owner explicitly provided PCO screenshots to establish these
connections and said they do not want to do the Admin mapping themselves.

**How to apply:** Use the supplied hierarchy for location interpretation and
the staged Groups data for student classification. Ask only about genuinely
ambiguous business meanings; do not infer them from a source name alone.

Fold the shared **Other → Hangout** room into **UpStreet attendance**.

**Why:** The owner explicitly answered, “Fold it into UpStreet attendance.”

**How to apply:** Include Hangout with UpStreet's rooms, deduplicating the same
PCO person across those rooms within the reporting scope. Do not assign it to
Waumba Land or publish it as a separate ministry.

Route the confirmed service slots as follows: UpStreet, Waumba Land and Transit
at 9:00 AM and 11:00 AM; InsideOut at 4:30 PM. The noon slot is excluded.

**Why:** The owner confirmed this interpretation against the Normal Service
Times event and November 8, 2026 source screenshot.

**How to apply:** Use the date's EventTime as a template, matching future
records by the same Event and Chicago-local start time. Do not map the Event
itself to one scope or reuse a dated EventTime ID literally.

Transit's time-labelled Check-Ins rooms indicate the **actual attended service**,
not the student's assigned group or roster. Prefer that room time over a
conflicting linked EventTime when assigning Transit attendance.

**Why:** The owner explicitly confirmed this meaning after reconciliation found
morning Transit rooms linked to another morning service or the evening service.

**How to apply:** Resolve the room's clock time through active Transit service
routes for the same event. Preserve person-level deduplication, volunteer
exclusions and unresolved-record review; do not fabricate Groups assignments.

Use the PCO grade label as a fallback only to resolve an existing cross-ministry
overlap on the latest completed Sunday: preschool → Waumba Land, Kindergarten–5th
→ UpStreet, 6th–8th → Transit, and 9th–12th → InsideOut. The Admin Check-In
resolver may show the child's Check-In display name, current grade and
mapped/assumed ministry and location; do not fetch or expose birthdates or other
child profile fields, or backcast today's grade into older attendance.

**Why:** The owner requested grade-based ambiguity resolution and child names
in the Admin-only exception workflow, while keeping aggregate reporting safe.

**How to apply:** A grade suggestion may choose only among eligible mapped
memberships when resolving an overlap on the latest completed Sunday. Keep
ambiguous shared routes, older weeks or unsupported grade labels unresolved;
never infer an age from a birthdate or fabricate group membership. A unique
service route may still establish attendance under the rule above.

Keep metric detail pages visually consistent: use the shared summary-card and
interactive trend-chart presentation, with comparable date, average and YoY
context where source data supports it. Preserve metric-specific source,
definitions and history; adult attendance remains manually entered.

**Why:** The owner explicitly requested consistent formatting and generally
consistent available data across metric pages.

**How to apply:** Reuse the common metric UI components where possible. Do not
invent unsupported values or change a metric's source or definition just to make
pages look alike.
