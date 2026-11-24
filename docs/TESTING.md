# Verification and Quality Gates

## Testing pyramid
- Unit: metrics with known input sets, timezones/DST, FY/week edges, engagement cumulative vs exact counts, 1–4 weighted averages, forecast interval/validation.
- Scorecard unit coverage: explicit rubric mappings, manual-versus-sheet evidence mode, response counts, zero versus missing, completeness and repeated aggregate values.
- Weekly scorecard history coverage: Excel dates map to the preceding Sunday, audience groups remain separate, fractional ratings survive, unknown groups and out-of-range values fail, comments stay excluded, and Admin-only RLS protects stored history.
- Metric health coverage: explicit higher/lower/target comparisons; missing, partial, invalidated, stale and insufficient evidence stay distinct; rule selection follows effective versions; donor/currency-ambiguous Giving measures are rejected; only Admin can author; published rows are immutable and draft RLS is tested.
- Contract: PCO, YouTube, Mailchimp, ClickUp fixtures, OAuth renew, 429/403, pagination, canceled scopes, provider schema drift.
- Integration: import→normalize→metric→API; replay and deduplication, partial data and backfills.
- Role security: Staff/Leadership forbidden donor drilldown through endpoint/export/AI/report; Admin auditable; direct ID probes.
- End-to-end: login, KPI drilldown, scorecard form, config preview/publish, forecasting controls, report preview/send test.
- Migration reconciliation: selected full weeks/year snapshots by source cell and source-of-truth evidence.

## Shipping gates
Each phase: schema migration reversible/forward-safe, CI green, synthetic fixture walkthrough, permission review, docs updated, data lineage present, no placeholder numbers presented as real, owner signoff for metric definitions.

Use the [Phase 5B acceptance walkthrough](PHASE_5B.md#acceptance-walkthrough) as a regression guide for changes to partial PCO versus complete workbook history, service/Sunday deduplication, historical coverage, snapshots, chart windows, YoY colors, entry and Admin permissions. Run database suites with `RUN_DATABASE_TESTS=1` on isolated PostgreSQL, never on the connected development database. `test:db` includes the scorecard persistence, metric-health registry, and access suites; other focused ministry suites may still be run directly. The Phase 5B closeout records the suites already run and their results.
