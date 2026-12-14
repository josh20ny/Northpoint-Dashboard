# Architecture / Product Decision Log
**Legend:** APPROVED = user decision; PROPOSED = technical recommendation; OPEN = not decided.

| ID | Status | Decision | Rationale/guardrail |
|---|---|---|---|
| D-001 | APPROVED | Build first in Replit; design portable to GitHub/future hosting | Avoid vendor lock-in |
| D-002 | APPROVED | No mandatory tech stack | Select on maintainability and agent reliability |
| D-003 | PROPOSED | Next.js + TypeScript frontend, PostgreSQL, Python workers | Established ecosystem and analytics tooling; validate Replit ergonomics |
| D-004 | APPROVED | Use Google/NP accounts; Replit sign-in acceptable initially | Hide behind replaceable auth adapter; domain allowlisting / invites |
| D-005 | APPROVED | Roles Staff, Leadership, Admin; personalization future | RBAC now, not ministry-based homepage requirements |
| D-006 | APPROVED | Person-level attendance allowed to authenticated appropriate staff; person-level giving Admin only | Enforce at every boundary |
| D-007 | APPROVED | Engaged 1/2/3/4 = active in at least 1/2/3/4 of giving, serving, groups, child/student regular check-in | 'Regular' definitions pending |
| D-008 | APPROVED | Configurable health thresholds, weights, metric definitions | Version config and history |
| D-009 | APPROVED | Show Actual, Target/Plan, Statistical Forecast separately | Forecast is not goal |
| D-010 | APPROVED | Preserve historical unusual periods; forecasting should learn seasonality/changes | Enable change-point/event covariates and transparently report model risk; never force arbitrary exclusion |
| D-011 | APPROVED | Forecast attendance first; generalizable architecture | Avoid unnecessary V1 model surface |
| D-012 | APPROVED | Preserve existing scorecards; future admin-configurable, commonly scale 1–4 | Version templates |
| D-013 | APPROVED | Native manual entry with form/sheet ingest as useful | Keep provenance of survey aggregates |
| D-014 | APPROVED | Planning Center Services authoritative for service plan | Link to dated service occurrence |
| D-015 | APPROVED | Configurable reports/alerts to ClickUp channels | Review API availability and report approval policy |
| D-016 | APPROVED | AI answers questions and proactively detects anomalies | Evidence, permission-scoped tools |
| D-017 | APPROVED | GA4 and podcast/social/email integrations desired | Provider capability/discovery gates |
| D-018 | APPROVED | Phased V1 order proposed previously accepted | See ROADMAP |
| D-019 | APPROVED | OAuth-first integration administration | Exceptions require review, never collect provider passwords inside app |
| D-020 | APPROVED | Signed-in Staff and Leadership may see broad aggregate Giving. Person-linked financial data is Admin-only. | See the November 10 Giving decision and November 18 development privacy boundary. |
| D-021 | OPEN | Exact regularity criteria & denominator for engaged levels | Rule registry and backtests |
| D-022 | OPEN | Weekly health summary destination and auto-send gate; any health scope beyond the Phase 7 closeout | The approved Phase 7 scope is closed for development; report delivery and any new ministry scope remain open. |
| D-023 | APPROVED | Use Planning Center wherever it records the measure. Use the accepted workbook for genuine gaps and comparison. | Phase 5B applies this per metric, population, scope and period. |
| D-024 | APPROVED | Preserve source history; separate explicit lifecycle markers from completed-scan absence; no automatic purge in development | Missing is not deleted; retention/privacy deletion require pre-production decisions |
| D-025 | APPROVED | Close Phase 3 for development with explicit live-verification deferrals; proceed to Phase 4 | Not production acceptance; do not wait for long rescans or claim deferred checks passed |

New decisions must be dated with owner, alternatives, migration impact, and tests.

## Regular Sunday service-time change — 2026-11-29

**APPROVED**, owner: product owner. Starting December 6, 2026, the first
regular Sunday service is 9:30 AM and the second remains 11:00 AM. Preserve
earlier service-time eras, including the PCO first service at 9:00 AM through
November 29, 2026; do not rewrite historical records or effective-dated routes.
InsideOut remains at 4:30 PM.

Alternative: keep the 9:00 AM first service after December 6. Migration impact:
none; the server-side recurring route now expects the December 6 9:30 AM
Planning Center template. The corresponding audited CMS mapping was not changed
by this code update and must be present before those records can route. Tests
cover current 9:30 routing, earlier 9:00 room labels, and date-aware history
labels.

## Phase 5B source and display decisions — 2026-11-18

**Approved by the product owner in the post–Phase 5 walkthrough and written clarification.** Planning Center is the authority for any number it records or that can be calculated faithfully from its API records. Read synchronized server-side data. Investigate a temporary sync failure, incomplete publication or discrepancy with the workbook before classifying that period’s coverage. Keep a usable partial PCO value visibly partial. For documented periods or measures outside PCO coverage, use an accepted, comparable workbook observation with lineage. Manual auditorium headcounts remain available. Compare overlapping sources privately by metric, definition, date, period, scope and unit. Record the difference and its explanation without overwriting either observation.

The earlier approvals to trust and bulk-import workbook history still apply to the original batch. They no longer require each imported series to appear as a separate staff KPI. Raw evidence, prior decisions, revisions and audit events retain their history. The [walkthrough brief](PHASE_5B.md) governs the requested cards, charts, detail pages and administration changes. It distinguishes approved requests from implementation choices and later phases.

The overview requires a selectable four-week average and year-over-year comparison, plus a separate YTD chart with an eight-week moving average. Adult history highlights positive YoY in green and zero or negative in red. Weekly giving units count all qualifying units that gave. Connection distinguishes active people from meeting attendance. The two-row child/student view separates attendance and first-time check-ins by service and Sunday total.

### Giving units scope clarification — 2026-11-20

The current Giving Units metric counts distinct Planning Center people who made
at least one succeeded, non-refunded donation designated to the effectively
mapped General Giving fund during that reporting week. Count a person once
regardless of repeat gifts or split designations; do not merge explicitly linked
joint givers for this measure. Keep first-time and lapsed giver definitions
separate: they remain Northpoint-wide person/family signals under the existing
Giving policy. Historical workbook people counts are not substitutes unless
their fund scope, population and period match.

For Connection participant totals, use the eligible population from the approved Planning Center Groups mapping. Count each person once across those active, non-archived groups; do not substitute meeting attendance, RSVP or unfiltered roster counts.

Phase 5B classified publication coverage at read time, extended the missing PCO aggregates and retained only compatible workbook gap fills. Regression checks cover overlapping complete/partial/zero values, true gaps, source transitions, replays, auditability and role boundaries; see the [closeout](PHASE_5B.md#acceptance-walkthrough).

### Phase 5B closeout — 2026-11-20

The owner approved closing Phase 5B for development. Phase 6 may proceed. This approval accepts the implemented development scope and the documented source-quality limitations; it does not approve production deployment, production writes, unattended scheduling or production privacy/retention rules. See the [closeout evidence](PHASE_5B.md#acceptance-walkthrough).

### Phase 6 development closeout — 2026-11-22

**APPROVED by the product owner.** Close the implemented configurable scorecard
scope for development after reviewing the signed-in SPD scorecard and successful
weekly-history import. The development database contains 298 individual response
details across 144 Sunday/audience groups. This does not approve production
deployment or writes, unattended processing, or production privacy and retention
policy. See the [Phase 6 closeout](PHASE_6.md).

## Phase 7 health policy approach — 2026-12-01

**APPROVED by the product owner.** Define ministry health in plain language and
implement each ministry's approved formula as code-owned policy, one ministry at
a time. Keep the evaluator separate from its policy source so an Admin-adjustable
policy source can be reintroduced later if approved. Until then, Admin rule
editing, previews and publishing are paused; existing database rule records are
retained but are not applied. No schema migration or rule-record deletion is
authorized.

Service Programming's approved meaning is: “The Service Programming Division is
healthy when adult Sunday attendance is trending upward over time and is
consistently growing year over year.”

For the first implementation, compare the latest four completed Sunday adult
totals' average with the preceding four-week average; each window needs at least
three complete Sundays. Compare the latest four same-numbered-Sunday totals with
their prior-year counterparts; at least three matched weeks must be above last
year and the matched-week average must also be higher for a positive signal.
Apply the same consistency test symmetrically for a negative signal. Both
signals positive means Healthy; both negative means At Risk; mixed or neutral
means Watch. Missing/partial/unrecorded or conflicting comparisons remain
insufficient data, not zero.

Alternatives considered were continuing to let Admins edit and publish numeric
thresholds now, or waiting to approve all ministry definitions together. The
selected approach keeps health data-derived and reviewable while supporting
one-ministry-at-a-time approval. Implementation impact: server and UI changes
only; existing rule tables and records remain intact. Tests cover formula
boundaries, missingness, aggregate-only approved baselines, API response shape
and status colors. Phase 7 remains open until the remaining ministries are
defined and reviewed.

The rule-record retention decision above was superseded for development data by
the 2026-12-02 Admin health editor retirement decision below; the schema remains.

## Phase 7 Admin health editor retirement — 2026-12-02

**APPROVED by the product owner.** Remove the metric-health rule editor from
the Administration page and delete its stored development rule rows. The
development database had one Giving total draft; its saved thresholds are
removed. Keep the table and paused API structure as a future rebuild seam.
Do not change production data or drop the database schema.

## Phase 7 Giving health formula — 2026-12-02

**APPROVED by the product owner.** Giving health tracks: (1) General Giving
MTD and YTD dollar growth
against prior month/year, (2) MTD distinct General Giving people growth both
month over month and year over year, (3) increasing first-time givers, (4)
decreasing average time from first to second gift, and (5) decreasing average
time from first gift to recurring setup. Each indicator needs Healthy, Watch or
At Risk, with one cumulative overall status. Exact period pairings, status
boundaries, cohort maturity and minimum evidence are specified in the approved
formula below.
Only aggregate results are approved for non-Admin views; identities and
person-linked financial data remain Admin-only.

**APPROVED follow-up:** Evaluate weekly through the latest completed Sunday,
using matched elapsed periods for comparisons. This preserves weekly updates
without comparing a partial month to a full prior month. The exact comparison
pairings are defined below.

**APPROVED follow-up:** Each first-gift timing indicator includes average days
to the event and the share of its mature first-time-giver cohort reaching that
event as follow-up progresses. Do not impose a fixed 90- or 180-day goal
deadline. Compare cohorts at equivalent ages using the approved methodology
below. Planning Center's recurring-donation schedule records include person
linkage, status and `created_at`; the event is the first schedule created after
the first gift, even if it later stops. Current active schedule count remains a
separate snapshot.

**APPROVED follow-up:** First-time giver counts and second-gift timing use the
existing Northpoint-wide first-recorded-gift definition across all funds; the
second gift may also be to any fund. General Giving dollars and distinct people
remain scoped to General Giving.

**APPROVED follow-up:** Group first-time givers by calendar month for timing
trends. Calendar month is a cohort grouping only, not a conversion deadline.

**APPROVED follow-up:** Give the five indicators equal weight in the composite.
Three or more Healthy indicators means overall Healthy; three or more At Risk
indicators means overall At Risk; otherwise the aggregate is Watch. Handling of
signals without enough evidence is **Insufficient data**; do not score the
composite unless all five indicators have adequate evidence.

**APPROVED follow-up:** A monthly timing cohort needs at least five first-time
givers and at least five observed conversions before its timing average/status
is scored. Otherwise that indicator has Insufficient data.

**APPROVED follow-up:** Compare the latest three eligible monthly timing
cohorts with the preceding three, at equivalent ages since first gift. This
comparison span is not a deadline to convert.

**APPROVED full formula:** For MTD comparisons, use the same elapsed days on
both sides, capped to the shorter month; compare YTD dollars with the same
calendar cutoff last year. Compare MTD General Giving people and all-fund
first-time givers with matched prior-month and prior-year periods. For the
dollar, people and first-time indicators, both comparisons improving means
Healthy, both worsening means At Risk, and mixed or flat means Watch. For the
two timing indicators, a shorter average plus higher cohort conversion share
means Healthy; a longer average plus lower share means At Risk; mixed or flat
means Watch. The recurring event is first schedule creation after the first
gift, whether or not that schedule remains active. A timing cohort requires at
least five first-time givers and five observed conversions. The composite uses
an equal-weight majority (three or more Healthy or At Risk, otherwise Watch)
and is Insufficient data if any indicator lacks adequate evidence.
Timing uses calendar days from first-gift date to the event; the six selected
complete monthly cohorts are compared at their shortest common follow-up age.

## Phase 7 kids/student first-visit scope — 2026-12-02

**APPROVED by the product owner.** For Phase 7 health, the first-time
population is a person's first eligible attendee Check-In (regular or guest)
across Waumba Land, UpStreet, Transit and InsideOut in available history.
Attribute that event once to the ministry of the first visit. A Check-In in
another Northpoint ministry does not disqualify someone, and aging from Waumba
Land into UpStreet does not reset first-time status. Later return visits and
the two-of-three-Sundays regularity measure may use any linked Northpoint PCO
Check-In.

Existing Phase 5 ministry-specific first-time series are not redefined by this
decision. The health formula is approved separately below.

**Why:** The owner selected the shared population across the four kids/student
ministries after a read-only preview showed that a strict Northpoint-wide
first-check-in rule leaves no recent first-time cohorts for Transit or
InsideOut.

**How to apply:** Keep the first-time cohort separate from existing
ministry-specific reporting. Apply the shared health rule independently to
each ministry, and keep person-level source data server-side.

## Phase 7 kids/student health formula — 2026-12-02

**APPROVED by the product owner.** Apply the same five-indicator policy
independently to Waumba Land, UpStreet, Transit and InsideOut. Recalculate
weekly through the latest completed Sunday. The policy is code-defined now,
with its inputs kept separate from the evaluator so a future approved
user-adjustable source can reuse the calculation.

- **Sunday attendance:** compare the latest four completed Sunday totals with
  the preceding four-week average. At least three complete Sundays are required
  in each window. Stable or higher is Healthy; lower is At Risk.
- **First-time visits:** compare the latest 13 weeks with the preceding 13
  weeks, counting each person's first eligible attendee Check-In (regular or
  guest) across these four ministries once. Higher is Healthy, lower is At Risk,
  and equal is Watch.
- **Return share and time to second visit:** compare consecutive 13-week
  first-time cohorts after each person has the same 60-day follow-up. A return
  is another linked PCO Check-In on a later calendar day. A higher return share
  is Healthy, a lower share is At Risk, and an unchanged share is Watch. The
  median time to a second visit is Healthy when it improves or is no more than
  seven days; it is At Risk only when the median worsens beyond seven days and
  the return share also falls; otherwise it is Watch.
- **Time to regular attendance:** regular means attending at least two of any
  three consecutive Sundays. Compare median days from first visit to first
  reaching that pattern at the same 60-day cohort age. A shorter median is
  Healthy, a longer median is At Risk, and an unchanged median is Watch.
- **Evidence:** each first-time comparison side needs at least 10 people. Each
  time-to-event side needs at least 10 people and 3 conversions. Show available
  aggregate values below those floors, but mark the affected status Insufficient
  data. Incomplete source coverage or uncertain ministry attribution also
  withholds affected statuses; unknown values are not treated as zero.
- **Overall status:** equal-weight majority across the five indicators: three
  or more Healthy means Healthy; three or more At Risk means At Risk;
  otherwise Watch. If any indicator is Insufficient data, the overall status
  is Insufficient data.

The four cards show the plain-language health definition, current/reference
values, cohort evidence and status reasons in the existing ministry-page style.
Only aggregate counts, rates and medians leave the server; person keys and
Check-In identifiers do not.

## Phase 7 pending Check-In reviews — 2026-12-03

**APPROVED by the product owner.** Do not hide otherwise evidence-qualified
kids/student health statuses solely because relevant Check-In records still
need review. Exclude those unresolved records from first-visit, return and
regular-attendance calculations. When the remaining source coverage and sample
sizes satisfy the approved rules, show the available statuses as provisional
and clearly warn that review may change them. Keep any indicator Insufficient
data when its own source coverage or evidence floor is not met; the overall
status remains Insufficient data if any indicator is still insufficient.
Sunday attendance continues to use its independent completeness checks.

**Why:** The owner wants useful health indicators while Check-In cleanup is
underway, without treating unreviewed records as confirmed evidence.

**How to apply:** Keep pending-review counts visible, exclude the pending
records from calculations, and do not weaken the approved evidence floors or
other source-completeness requirements.

## Phase 7 partial Sunday attendance — owner-approved update

**APPROVED by the product owner.** For the Waumba Land, UpStreet, Transit and
InsideOut attendance indicator, use every available non-null weekly total in
each four-Sunday window, including totals with `partial` quality. One reported
Sunday in each window is enough to calculate the averages; missing or null
weeks are excluded, not counted as zero. Stable or higher recent attendance is
Healthy; lower is At Risk. When either window uses partial totals, mark the
attendance result provisional, show each window's reported-Sunday denominator
and warn that review may change the result.

This supersedes only the previous three-complete-Sunday attendance floor and
independent-completeness-check language. Pending Check-In records remain
excluded from person-level first-visit, return and regular-attendance
calculations. Other approved evidence requirements are unchanged.

**Why:** The owner wants the health formula to use currently published partial
attendance totals instead of withholding the indicator while related Check-In
records are reviewed.

**How to apply:** Include non-null `complete`, `verified` and `partial`
attendance values in the four-week averages. Keep the missingness and review
warning visible; do not infer zero attendance for weeks without a total.

## Phase 5 source trust, order and Giving visibility — 2026-11-10

**APPROVED**, owner: product owner. Accept accurately retrieved PCO data without
granular verification of every source value; verify faithful ingestion, storage,
calculations and display. Build current/future ingestion first, then historical
backfills for all Phase 5 areas within Phase 5. Most PCO history starts around
2022; this is not a fixed universal cutoff. Use PCO and the accepted workbook
for historical coverage, particularly Giving, without double-counting overlaps.

The owner clarified: “For now everyone can see giving numbers broadly, but
anything specific tied to a person ID or name should only be visible to admins.”
Signed-in Staff, Leadership and Admin may see broad aggregate giving; donor
IDs/names, individual giving signals and transactions remain Admin-only.
No numeric small-cell threshold, arbitrary donor filter or person-level
financial cross-domain join is approved by this clarification.

### Groups synchronization policy — 2026-11-17

**APPROVED**, owner: product owner. Keep full-history Groups reconciliation
so changes to older memberships and event attendance are not silently missed.
Planning Center does not expose reliable update timestamps or a bulk Attendance
collection; the completed Groups backfill took 3 hours 52 minutes. Continue to
use bounded, rate-limit-aware page batching, resumable progress and accurate
freshness reporting, but do not replace full reconciliation with a recent-only
sync merely to make routine runs faster. No new scan, schedule change or
production deployment is authorized by this decision.

### Transit Weekend serving scope — 2026-11-18

**APPROVED**, owner: product owner. Report PCO's Transit Weekend source as a
separate scope on Transit, never merged into regular Transit totals. Keep the
documented scheduled and accepted response definitions; neither proves actual
participation. The separate source route starts with its first staged local
plan date and remains effective for future records. No source scan or
production deployment is authorized by this decision.

### Shared ministry-page hierarchy — 2026-11-12

**APPROVED**, owner: product owner. Keep ministry detail pages consistent:
attendance first, then formula-based health metrics, then other KPIs such as
social, YouTube and email measures. Health formulas will be refined in a later
phase; do not show invented scores before their definitions are set. Put manual
entry and other user-input controls in collapsed sections at the bottom of the
page so they do not compete with the reported data.

This was the Phase 5 layout. For subsequent work, use the page-specific order and control placement in [Phase 5B](PHASE_5B.md).

The owner defined first-time giving as the first recorded giving event for the
person/family at Northpoint, and lapse as three consecutive missed expected
gifts after a consistent cadence. They accepted four gifts/three matching
intervals with up to two days' variation as the starting consistency rule and
required an Admin-adjusted, versioned formula. These restricted signals should
feed later health work. Use explicit PCO joint-giver relationships, not guessed
households or implicit cross-product person-ID matches. Irregular/insufficient
patterns remain unclassified. No financial signal is itself a health score.

Alternatives: Admin-only totals, exhaustive source-value review, or deferring
all historical backfills. Migration impact: additive restricted source/domain
and safe aggregate models only. Tests must verify source-to-storage/display
fidelity, idempotency, dates/currency precision, overlap handling and all-role
isolation of person-linked financial fields. Live consent changes, sensitive
development data, production and scheduling still require their separate gates.

## Phase 4 adult attendance rules — 2026-11-09

### Rolling-window clarification and existing prior-year source — 2026-11-09

The owner confirmed "Change the number of weeks" for adjusting the rolling
four-week average. Default four; support 1–52 calendar weeks. Do not edit the
calculated attendance number. Use complete valid totals within the selected
definition/window, include genuine zeros, and exclude rather than zero-fill
missing/partial/unrecorded/invalidated Sundays. Show the denominator and bounds.

The owner said YoY depends on available 2025 data and offered another workbook
if missing. Inspection found that the already accepted workbook contains 2025
in-person weekly totals under `Historical - Adults!P34`. Use its numbered-week
alignment for 2026 comparisons, labelled explicitly; do not pretend total-only
history supplies separate first/second service counts. Existing complete
recorded comparisons take precedence. Do not divide by zero, pick silently
between conflicting accepted sources or broaden Staff raw-workbook access.
This supersedes older open-window/comparison statements for this implemented
adult-attendance comparison surface, not unrelated metric definitions.

### Simpler routine weekly entry — 2026-11-09

The owner reported that entering the previous Sunday's counts took three steps
and asked for a simpler flow. The implementation now uses a recent-Sunday
default, both adult service counts and one atomic save. Notes are optional.
Reuse known service setup without requiring new scheduling records per date;
when timing is unknown, preserve ministry/date/source-slot aggregate meaning
instead of inventing instants. This changes entry mechanics, not who is counted
or the distinction between measured zero and unrecorded. Retain authenticated
actors, immutable correction history, optimistic conflicts and safe retries.

### Superseding workbook acceptance — 2026-11-09

**APPROVED, owner instruction:** “everything pulled from the workbook spreadsheet
provided in the files of this project is accurate and should just be imported
and displayed where appropriate. We don't need a bunch of steps to show the
historical data.”

Under Phase 5B this acceptance applies to eligible gaps and reconciliation. The provided workbook is an accepted historical source. Batch authority is
recorded once for its batch and fingerprint, not per week or cell. Mapped,
usable historical values should bulk-import into the appropriate implemented
metrics without repeated publication acknowledgements or independent
comparison demands. Cached numeric workbook values may be used as accepted
source values; this does not claim formulas were independently recomputed.

Preserve existing zero/unrecorded exceptions, snapshot cutoff, typed/date
validation, explicit ministry/metric mappings, access restrictions and source
lineage. Missing/unreadable source values, duplicate/contradictory mappings and
manual corrections must not be silently overwritten. Do not invent timestamps,
people or values for unimplemented metrics.

For the one-time owner-directed import, record origin `owner_instruction`,
immutable basis and matching batch SHA; attribute automation to the system
(null actor), not to a fabricated authenticated owner/Admin. Keep existing
weekly reviews intact as historical evidence, not a prerequisite to importing
the rest. New approved/staged adult mappings on that accepted batch import
automatically in the same transaction. Do not implicitly trust unrelated uploads.

This supersedes earlier per-week real-data publication requirements for the
accepted workbook; it does not enable production, provider scans or schedules.

**APPROVED**, owner: product owner. Adult attendance is “Just the headcount of
people sitting in the auditorium during each service”; volunteers, people on
stage and people not attending the service are not counted. Summing service
counts measures service attendance, not deduplicated unique people.

The four online-only Sundays (April 12, 19, 26 and May 3, 2026) are unrecorded,
not zero. The owner also said Northpoint intentionally takes approximately two
Sundays off each year and does not want those recorded as zeros affecting
averages. This supersedes the earlier general past-blank-to-zero interpretation
for these known exceptions; do not infer the dates of other intentional breaks.
January 25 retains its separately confirmed zero and ice-storm context.

Manual counts need no approval and must be adjustable. Corrections retain
previous revisions and the authenticated editor; no approval queue is required.
Historical evidence review remains distinct from deliberate historical promotion. Later decisions above set source authority, adult averaging and YoY alignment. Unverified clock times still require dated evidence.

Alternatives: Admin-approved manual submissions, treating all past blanks as
zero, or interpreting counts as unique people. Migration impact: additive
attendance definitions, immutable observation revisions and restricted historical
lineage; no raw source changes. Tests must cover immediate manual visibility,
correction conflicts, zero versus unrecorded, historical evidence eligibility,
and role restrictions.

## D-025 — Phase 3 development closeout — 2026-11-09

**APPROVED**, owner: product owner. Close Phase 3 for development with these
live-verification deferrals rather than waiting for long scans:

1. Fresh People/Services/Check-Ins scans to establish the new lifecycle baseline.
2. A first scheduled three-product cycle and controlled restart/recovery exercise.
3. Real expired/revoked-access failure and reconnect recovery.

The owner accepted moving on to Phase 4 under the stated development-only
boundaries. Existing validated imports remain usable within their documented
coverage; lifecycle absence remains unassessed until new tracked scans complete.
Keep the schedule disabled until ready to demonstrate it; do not rely on
unattended freshness. Recovery cases retain synthetic evidence only where no
live demonstration exists.

These are deferred checks, not passed checks or permanently waived requirements.
Complete them before production. Production hosting, retention/privacy-deletion
procedures and release approval remain separate gates. No metric publication,
source/history deletion, broader scopes, credential changes, or automatic imports
are authorized by this closeout.

**Why:** the owner does not want to wait for long scans now and explicitly chose
development closeout with the described deferrals.
**How to apply:** proceed with Phase 4 development without reopening Phase 3 just
to require these scans; carry the unresolved checks into the pre-production
acceptance checklist. Use real Admin authorization for future live exercises.

Alternative: keep Phase 3 open until all demonstrations complete. Migration
impact: none; documentation-only approval, no runtime or database changes.
Verification: preserves the recorded non-destructive acceptance results and
existing synthetic test evidence without claiming new live executions.

## D-024 — Planning Center lifecycle rules — 2026-11-09

**APPROVED**, owner: product owner. Inactive/archive markers retain source
history and never erase past attendance. Only explicit provider deletion evidence
may support a deletion label; a missing record is instead “Not seen in latest
completed scan.” Permissions, filters and accessible history can explain absence.
Failed, paused, partial or cancelled scans must never infer absence. Reappearance
clears the missing flag while preserving observation and source evidence.
No automatic purge in development; this is not a decision to retain forever.
Fixed retention periods and privacy-deletion procedures require separate
pre-production approval. No metric formulas or historical totals change.

Alternatives: infer deletion from absence, automatically purge, or leave lifecycle
untracked. Rejected because they confuse access/coverage with source deletion.
Migration impact: additive per-run observation ledger and presence references,
Admin-only forced RLS and append-only observation protection. Legacy/in-flight
runs are not retroactively declared complete lifecycle assessments.
Tests: page-savepoint integration, independent observation of older payloads,
completion-only assessment guard, reappearance, metadata-only summary, and
preserved authorization boundaries. Universal deleted-object discovery remains
unsupported; a stored `deleted_at` is presented as an explicit source marker,
not a claim that every deletion is discoverable.

## Phase 2 sample gate and direct Planning Center authorization — 2026-11-08

**APPROVED**, owner: product owner. Proceed into Phase 3 and “Build direct OAuth
connection” after built-in connector discovery returned no Planning Center match.
Use server-side confidential OAuth with PKCE and only People, Services and
Check-Ins product scopes. This is not approval of Giving, Groups, operational
metric publication or broader person-level views. An Admin must confirm the
returned organization before ingestion; do not infer an organization from its name.

Before proceeding, a read-only application-evidence check found six current
owner-confirmed approvals: January 4 (446/464), January 11 (462/448) and January
18 (421/410), all 2026. Approval hashes match the currently approved mappings
and staged values of the imported workbook. The report computes three approved
weeks. This supersedes earlier chronological notes that these approvals were
outstanding, but does not convert them into independent two-source verification.

Alternative: pause Phase 3 rather than build direct OAuth. Migration impact:
additive restricted connection, OAuth flow, durable sync and normalized source
projection tables; existing workbook/source history retained. Tests cover
scope restrictions, current Admin authority, state/session/PKCE replay, source
pagination, safe retry, revision idempotency and token encryption/refresh/revoke.

## Historical review input and ordering — 2026-11-07
**APPROVED**, owner: product owner. Finish Phase 2 reconciliation before starting
Phase 3. Use the supplied legacy workbook and include all data in review.
This selects the file as review input, not as authoritative metric truth or as
byte-equivalent to the original manifest. The response “All data” did not provide
a calendar snapshot date at that point; it was subsequently confirmed below.
Alternatives: a replacement workbook or proceeding with Planning Center first.
Migration impact: none for offline discovery. Verify the actual fingerprint,
all-sheet coverage, unknown values and copy dependencies; obtain explicit
mapping/source/date approvals before importing and approving real weeks.

## Legacy workbook snapshot — 2026-11-07
**APPROVED**, owner: product owner. The supplied workbook was exported or last
updated “yesterday,” interpreted as **2026-11-06** relative to 2026-11-07 in
America/Chicago. Use that date for this working-copy snapshot, not its filename,
latest populated Sunday or upload timestamp. This does not approve metric
semantics, source authority, manifest equivalence or any weekly values.
Alternatives: leaving the date unknown or obtaining a replacement export.
Migration impact: none; retain this date with any subsequent import provenance.
Tests: valid calendar input, inclusive snapshot boundary, future-week flags,
unknown snapshot handling and preservation of all source rows.

## Adult legacy source naming correction — 2026-11-07
**APPROVED**, owner: product owner. “SPD F = adult_service_1, SPD I =
adult_service_2, diagnostic_sum= adult_services_total”.
Use these exact names for the selected workbook review. The existing review
sum of F and I is named `adult_services_total`; apply the subsequently confirmed
attendance date rule below to blank inputs.
This does not name SPD L or Dash C, approve weekly values, establish unique-person
counting, set service times or publish a canonical metric.
Alternative: the earlier tentative adult attendance terminology, which the owner
said needed correction. Migration impact: none; offline labels/exports only.
Tests: exact source names, derived total, explicit zero, unknown inputs,
and no implied mapping of SPD L to the derived total.

## Owner-confirmed attendance review — 2026-11-07

**APPROVED**, owner: product owner. Add an explicit owner-confirmed review
option alongside the existing two-source comparison. This is an intentional
approval-policy change: an authenticated Admin may record owner verification
of exact adult service attendance values with an explicit acknowledgement and
a review-basis note. It is not independent two-source verification.

Initially limited to `adult_service_1` and `adult_service_2` with unit
`attendance_count`. Require known, nonnegative integer evidence, a note of at
least 20 characters, and the current evidence hash. Waive only the missing
second-source requirement. Conflicts, missing values, invalid/future dates,
external dependencies, unresolved shared formulas and other existing blocking
quality flags remain blockers. Informational flags remain visible.

Preserve the review method, note, authenticated reviewer, timestamp and exact
evidence binding in immutable history and protected reports/exports. Existing
reviews remain two-source reviews; changing evidence invalidates either method.
Owner-confirmed reviews count toward reviewed weeks, but the method must remain
visible and must never imply independent corroboration or metric publication.
No automatic approvals, real-data test approvals or canonical metrics.

Alternative: obtain a second independent attendance source and retain only the
existing comparison policy. Migration impact: additive review-method column
and constraint, with existing reviews defaulting to `two_source`. Tests:
explicit acknowledgement, note length, source quality, stale evidence,
immutable review identity/method, protected exports and authorization.

## Imported workbook review cutoff

**APPROVED**, owner: product owner. After the supplied workbook was imported
with snapshot 2026-11-07 rather than the earlier 2026-11-06 review date, the owner
said “either date is fine.” Use the existing 2026-11-07 batch and cutoff for
ongoing review; do not require another upload or change immutable provenance.
This accepts the review cutoff, not a new claim about the file's export time.
The actual fingerprint matches the reviewed source. No adult service dates
fall between the two cutoffs, so past/future classifications are unchanged.
No mapping or weekly application approvals are implied. Alternative: another
import dated November 6. Migration impact: none. Verify that the dated review
has identical adult classifications and preserves source values.

## Owner-verified attendance sample counts

**CONFIRMED**, owner: product owner. In response to the sample-count review,
the owner selected “I verified these counts” for the selected legacy workbook:

| Sunday | adult_service_1 | adult_service_2 | adult_services_total |
|---|---:|---:|---:|
| 2026-01-04 | 446 | 464 | 910 |
| 2026-01-11 | 462 | 448 | 910 |
| 2026-01-18 | 421 | 410 | 831 |

No verification basis or corrections were supplied. Record this as owner
confirmation, not an independently documented source comparison or an
authenticated application approval. The owner also confirmed the workbook
has not yet been imported. Import, mapping review, staging and application
reconciliation approvals remain outstanding; Phase 2 is not closed.

## Attendance blank/zero date rule

**CONFIRMED**, owner: product owner. Blank or zero attendance entries in the
past are zero-attendance days because there were no services or services were
cancelled. Future blank or zero entries have not happened yet and must not
be recorded as actual attendance. This supersedes the prior assumption that
all past blank attendance inputs are unknown.

For this immutable workbook review, use the accepted imported 2026-11-07 cutoff as
the as-of cutoff (on/before is historical; later is future). Keep original
cells separate from interpreted attendance and retain all future source rows.
Apply only to explicitly mapped attendance inputs with matching valid dates,
not giving, other metrics, formula failures, invalid values or missing formula
caches. Do not choose a specific cancellation reason for each zero without
evidence. Raw staging and authenticated publication approvals remain unchanged.

## January 25 attendance context

**CONFIRMED**, owner: product owner. For 2026-01-25, the owner initially said
attendance was not recorded because of an ice storm, then clarified:
“technically it was 0 attendance.” The clarification supersedes the unknown
interpretation: preserve SPD F/I zeroes and `adult_services_total = 0`, with
ice-storm context. This does not confirm service cancellation, approve other
weeks, or constitute an authenticated mapping/publication approval.
Offline review context is scoped to the reviewed workbook fingerprint.

## Phase 2 authorization — 2026-11-07
**APPROVED**, owner: product owner. Proceed with the roadmap's historical
workbook explorer, explicit mapping review, raw-only staging and reconciliation.
Alternatives were remaining at Phase 1 or starting live connectors; live
connectors and authoritative metrics remain out of scope. Migration impact:
additive import lineage/review tables plus private original-file storage.
Tests cover discovery, source quality, authorization, approval, rollback and
re-import. Source authority and real sample-week approval remain owner decisions.

## Implementation recommendation — 2026-11-06

**PROPOSED**, owner: implementation agent; awaiting product-owner acceptance.
Use the provided React/Vite + Express TypeScript structure with PostgreSQL/Drizzle
and generated OpenAPI contracts in Phase 0 instead of introducing Next.js.
This follows approved D-002 (no mandatory stack). Alternatives, tradeoffs, migration
boundary and verification commands are recorded in `IMPLEMENTATION.md`.
No owner-approved product decision or unresolved business definition is changed.

## Admission policy — 2026-11-07

**APPROVED**, owner: product owner. Use invite-only access and reserve the first
Admin invitation for the email supplied privately in this conversation (stored
only in the development database). Alternatives were open domain admission or
leaving admission unconfigured; no domain is inferred from public websites.
Migration impact: user/invitation/session tables; no automatic user provisioning
on startup. Tests: invitation expiry/revocation/replay, provider-subject collision,
role spoofing, session revocation and last-active-Admin protection.

## Historical Giving period measures — 2026-11-18

**APPROVED**, owner: product owner. Publish the workbook’s Monthly Recurring
Gifts values and Giving Units per week/month as separate source-labeled
historical measures. The owner clarified the core measures as dollar giving
totals and counts of people who give.

The monthly recurring amount is a subtotal and must not be added to General
Giving. Historical workbook giving-unit counts are people counts; do not merge
them into current PCO giving units that may group explicit joint givers.
Preserve blank workbook cells as missing. Store and display monthly periods as
months rather than Sundays. No new PCO sync or production publication is
authorized by this decision.

## Phase 5 development privacy boundary — 2026-11-18

**APPROVED**, owner: product owner. Approve the current, minimized Planning
Center data in the existing development environment only, under the established
role restrictions: broad Giving aggregates may be viewed by signed-in roles;
donor names/IDs, transactions and person-linked Giving signals are Admin-only;
the Check-In resolver may show child name and grade to Admins but not
birthdates; group/serving person-level data remains Admin-only.

This approval covers only the existing fields and staged data. It does not
authorize collecting additional sensitive fields, expanding provider scopes,
starting another PCO scan, enabling unattended processing, or using the data in
production. Numeric small-cell suppression, privacy/retention policy and
production approval remain separate decisions.

## Phase 5 development closeout — 2026-11-18

**APPROVED**, owner: product owner. Close Phase 5 for development after review
of the current signed-in dashboards, approved source mappings and applicable
historical backfills. Remaining source gaps, partial coverage, unresolved
Check-Ins and unavailable values stay explicitly represented as documented.
This is not approval to deploy, enable unattended processing, collect more
sensitive data, expand Planning Center scopes, or apply the development data
boundary in production. Production privacy/retention and numeric small-cell
suppression remain separate pre-production decisions.

## Giving timing cohorts — 2026-12-02

**APPROVED**, owner: product owner. Replace monthly recurring-setup cohorts with
complete calendar-quarter cohorts, comparing the latest three completed
quarters with the preceding three at the shortest common follow-up age. Require
at least three first-time-giver units in each quarter and three observed setup
events across each three-quarter comparison window for a health status.

Show observed aggregate counts, conversion shares and average setup time when
the evidence floor is missed. If a comparison window has no observed setups,
leave its average unavailable and keep the status Insufficient data; never
invent an average or performance status. The formula recalculates weekly through
the latest completed Sunday. This changes the Giving health formula only; it
does not change recurring active-count reporting, source permissions or the
separate production privacy/small-count gate. This supersedes the previously
approved monthly grouping, five-conversions-per-month floor and eligible-cohort
selection for both timing indicators.

## Phase 7 Connection health formula — 2026-12-06

**APPROVED**, owner: product owner. Keep health rules code-defined while
separating each policy from its evaluator so an approved adjustable policy
source can be added later. Do not restore the retired Admin editor.

Connection health has four equally weighted indicators:

1. Distinct people submitting the approved Planning Center group-interest form
   (form `1173343`) in the latest 13 weeks versus the preceding 13 weeks.
2. Median days from the form submission to the first eligible group membership
   (`joined_at`), comparing consecutive 13-week cohorts with the same 90-day
   follow-up age. Each cohort side needs at least five interested people and
   three joins. Show cohort size, join count and conversion share.
3. Active group count on the latest completed Sunday versus the same Sunday 52
   weeks earlier.
4. Distinct people in eligible active groups on those same two Sundays.

For the first, third and fourth indicators, higher is Healthy, lower is At Risk,
and equal is Watch. For time-to-join, a shorter median is Healthy, a longer
median is At Risk, and an unchanged median is Watch. Three or more Healthy
indicators means overall Healthy; three or more At Risk means At Risk;
otherwise Watch. If any indicator lacks its required evidence, overall health
is Insufficient data. Recalculate weekly through the latest completed Sunday.

The form scan may retain only submission timestamps and the linked PCO person
identifier needed for server-side aggregate calculations. Do not request form
answers, include Person profiles, or return person-linked results. Use only
complete, comparable group snapshots at the exact comparison Sundays; do not
interpolate or substitute a nearby snapshot.

The owner also explicitly approved matching Person IDs between the People form
submission and Groups membership records for this Connection metric only. This
is not a general cross-product identity policy.

**Why:** The owner wants Connection health to measure interest, progression
into groups, and growth in both groups and participants while keeping a future
adjustment option without an active admin editor.

**How to apply:** Keep the policy configurable in code and the calculation
server-side. Use existing People and Groups syncs, preserve missing source
coverage as Insufficient data, and show the definition, dates, denominators and
status reason on the ministry page.

### Connection exact group-count workbook fallback — 2026-12-08

**APPROVED**, owner: product owner. Use the accepted workbook's source-labeled
`workbook_group_count_2025` and `workbook_group_count_2026` values as historical
active-group comparison values only when the value is complete, its week is an
exact Sunday in the matching year, and its scope and unit are `all` and
`groups`. Prefer a complete PCO group-count observation when its source snapshot
was taken on that exact Sunday in `America/Chicago`. A PCO metric's report-week
label alone does not prove that the group roster was observed that Sunday.

The exact 2025-12-07 workbook group-count value is 76. The currently published
2026-12-06 PCO group-count and participant rows were sourced on 2026-12-01, so
they are not exact Sunday snapshots and cannot support the current health
comparison. The completed 2026-12-07 Groups sync cannot reconstruct the prior
Sunday's roster. Connection health remains Insufficient for the group snapshot
indicators until an exact 2026-12-06 observation is available; do not relabel
the Monday sync or infer the missing roster.

**Why:** The owner approved compatible workbook group counts as an exact-date
fallback, while the health policy requires matching Sunday snapshots.

**How to apply:** Keep source-specific workbook measures separate from staff
metrics, map only exact matching dates into the health calculation, and retain
PCO priority for complete exact-Sunday observations.

## Phase 7 development closeout — 2026-12-14

**APPROVED by the product owner.** Close Phase 7 for development with the
implemented code-defined policies and health cards for Service Programming,
Giving, Waumba Land, UpStreet, Transit, InsideOut, and Connection. Shared and
Guest Services teams remain serving scopes under Connection and do not receive
separate health scores in this phase.

The closeout accepts that results depend on available evidence. Missing
time-to-join cohorts, incomplete source coverage, and absent exact-Sunday group
snapshots remain Insufficient data; no nearby-date substitution or inferred
historical roster is authorized. This approval closes development scope, not
production deployment, data changes, privacy/small-count policy, freshness
thresholds, weekly report delivery, retention, or unattended processing.

**Verification:** 13 focused Phase 7 policy, source, API, and UI test files
passed (60 tests); the workspace typecheck passed on the closeout date.
