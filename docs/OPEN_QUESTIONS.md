# Remaining Owner Decisions and Acceptance Gates

This list records Phase 5 and Phase 5B closeout, plus questions reserved for
later phases or pre-production. Phase 5B closed for development on November 20,
2026. Approved source definitions and historical mappings are recorded in
`DECISIONS.md`, `PHASE5_STATUS.md` and `PHASE5_WORKBOOK_CROSSWALK.md`; older
draft questions below are not unresolved when those records already answer them.

## Phase 5 closeout

The owner approved Phase 5 development closeout on November 18, 2026. This
covers the current minimized development data boundary, accepted source
mappings and backfills, and the reviewed signed-in dashboard screens. It does
not approve additional sensitive fields or provider scopes. Production
deployment, unattended scheduling and production privacy/retention approval
remain separate.

No additional metric definition is currently needed to publish the approved
Phase 5 measures. Actual source gaps, unresolved Check-Ins, partial coverage
and unavailable historical values must remain visible as documented; owner
review is not a request to manually approve every PCO record.

## Phase 5B evidence established

- PCO coverage and accepted workbook gaps are evaluated by measure, population, scope and period under the source policy in [Phase 5B](PHASE_5B.md#source-selection). Remaining partial or unavailable historical values stay labeled; they are not silently treated as zero.
- Connection’s eligible active-participant population follows the approved Groups mapping. Dated PCO snapshots and separately validated historical gap-fill points remain distinct; no weekly PCO snapshots are invented.
- Unique people, membership records and meeting attendances remain separate measures. First-visit history and service attribution retain their documented coverage limits.
- Giving units count distinct PCO people with qualifying donations designated to the mapped General Giving fund. First-time and lapsed signals retain their separate Northpoint-wide definitions.

The closeout resolves Phase 5B implementation questions. Any new source evidence or changed metric definition requires a separately scoped follow-up.

## Reserved for later phases or pre-production

- Health definitions and formulas remain owner-review items ministry by
  ministry. Service Programming's code-defined rule is approved; Giving's five
  desired outcomes and cumulative status are defined, but its formulas remain
  open. Other ministries have no active health score until their definitions
  are agreed.
  The old Admin editor is removed and development rule records were cleared;
  the schema/API remain dormant for a future rebuild. Giving's first-time and
  time-to-event outcomes are now owner-requested aggregate health signals;
  cadence/lapse remain separate, and donor identities/person-linked signals
  stay out of non-Admin health results.
- For Giving health, matched elapsed periods through the latest completed
  Sunday are approved. Confirm exact period pairings, comparison/status bands,
  first/second-gift and recurring-setup cohort method, and minimum evidence
  before implementation. Timing indicators must include
  average days plus cohort conversion share as follow-up progresses, comparing
  equivalent ages without a fixed target deadline. First-time givers are
  grouped by calendar month, with a minimum of five first-time givers and five
  conversions. The approved composite is an equal-weight majority, and any
  unsupported indicator makes the composite Insufficient data. Confirm exact
  comparison pairings and direction/status rules.
- No age-based stale threshold is approved. Current health results show source
  freshness and preserve explicit stale/invalidated quality, but do not infer
  staleness from an invented number of days.
- Cross-domain household identity, return windows, cohort maturity, and
  engagement denominators belong to later engagement work. Do not infer them
  from matching provider IDs or aggregate workbook counts.
- YouTube, social, email, website analytics, podcast and ClickUp sources need
  their own provider access and product decisions; they are not missing PCO
  attendance or serving values.
- Fixed retention periods and privacy-deletion procedures require a separate
  pre-production decision. Current development behavior preserves source
  history and does not automatically purge it.
- Numeric small-cell suppression thresholds and privacy/retention rules for
  production remain open; the development approval does not establish them.

## Resolved definitions to preserve

- Giving aggregates are visible to signed-in roles; donor names/IDs,
  transactions and person-linked giving signals are Admin-only. The workbook's
  monthly recurring dollars and weekly/monthly giving-person counts are
  separate, period-labelled measures.
- Child/student attendance follows the approved event, location, service-time,
  ministry, grade-fallback and Check-In review rules. Unresolved Check-Ins
  remain visible and Admin-resolvable; missing links are not invented.
- Connection meeting attendance counts explicit attended records in Groups
  only, deduplicated by event/person. Services scheduled and accepted assignment
  counts remain separate and do not claim actual participation.
- Historical PCO and accepted workbook values are not added together. Use the
  PCO-first source policy, period, scope, effective dates and coverage in [Phase 5B](PHASE_5B.md#source-selection). The Phase 5 crosswalk records the historical inputs.
