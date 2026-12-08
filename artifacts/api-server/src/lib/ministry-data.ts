import type { PoolClient } from "pg";
import type {
  MinistryDataWorkspace,
  MinistryDataAdmin,
  MinistrySourceMappingInput,
  MinistryPublicationInput,
  MinistryPublicationResult,
  MinistryHistoryInput,
  GivingTransactionPage,
  MinistryComparison,
  MinistryChartSeries,
} from "@workspace/api-zod";
import type { Principal } from "./auth";
import {
  adminTransaction,
  AccessError,
  validCalendarDate,
  type AdminActor,
} from "./administration";
import { attendanceTransaction } from "./attendance";
import { comparisonDates } from "./attendance-comparisons";
import { completedSunday, shiftDate, sunday, chicagoDate } from "./attendance-calculation";
import { recordAudit } from "./audit";
import { digest } from "./planning-center-client";
import {
  getCheckInReview,
  readCheckInResolutions,
  resolveCheckIn,
} from "./ministry-checkin-review-store";
import {
  checkInTemplateIds,
  loadCheckInFactsForWindow,
  loadCheckInGradeFacts,
} from "./ministry-checkin-source";
import { reportingWeekEnding } from "./reporting-calendar";

export { getCheckInReview, resolveCheckIn };
import {
  summarizeGivingPatternsByWeeks,
  GIVING_PATTERN_VERSION,
  type GivingUnit,
} from "./giving-patterns";
import { currentGivingPolicy } from "./giving-policy";
import { canonical } from "./planning-center-source";
import {
  compileMinistryFacts,
  MINISTRY_DEFINITION_VERSION,
  MAPPING_ONLY_MEASURES,
  MINISTRY_SLUGS,
  SHARED_SERVING_SCOPES,
  MEASURES,
  SAFE_SCOPES,
  exactMinorUnits,
  ordinalSunday,
  type SourceFact,
  type SourceMapping,
  type MetricFact,
} from "./ministry-calculation";
import { acceptedBlankAttendanceIsZero } from "./workbook";

const mappingSelect = `SELECT id,product,object_type AS "objectType",external_id AS "externalId",supersedes_id AS "supersedesId",enabled,
 ministry,measure,scope,effective_from::text AS "effectiveFrom",effective_to::text AS "effectiveTo",note
 FROM ministry_source_mappings`;
const SOURCE_FACT_BATCH_SIZE = 2_000;
const SOURCE_FACT_LIMIT = 500_000;
const COMPARISON_MEASURES: Record<string, string[]> = {
  giving: ["giving_total", "giving_units", "first_time_givers"],
  connection: [
    "group_participants",
    "group_count",
    "group_attendance",
    "group_memberships",
    "group_leaders",
    "scheduled",
    "accepted",
  ],
  "waumba-land": ["attendance", "first_known", "scheduled", "accepted"],
  upstreet: ["attendance", "first_known", "scheduled", "accepted"],
  transit: ["attendance", "first_known", "scheduled", "accepted"],
  insideout: ["attendance", "first_known", "scheduled", "accepted"],
  "shared-teams": ["scheduled", "accepted"],
};
const CHART_MEASURES: Record<string, string[]> = {
  giving: ["giving_total"],
  connection: ["group_participants", "group_attendance"],
  "waumba-land": ["attendance", "first_known"],
  upstreet: ["attendance", "first_known"],
  transit: ["attendance", "first_known"],
  insideout: ["attendance", "first_known"],
};
const isStaffVisibleMeasure = (measure: string, title = MEASURES[measure]?.title ?? "") =>
  !/workbook|legacy|\bwb\b/i.test(`${measure} ${title}`) &&
  !["attendance_headcount", "member_attendance", "volunteer_headcount"].includes(measure);
const isCompleteMetric = (row: { quality: string; value: number | null } | undefined) =>
  !!row && row.value !== null && ["complete", "verified"].includes(row.quality);
const isReportedMetric = (
  row: ResolvedMetric | undefined,
): row is ResolvedMetric & { value: number } =>
  !!row && row.value !== null && ["complete", "verified", "partial"].includes(row.quality);
const seriesKey = (row: { measure: string; scope: string; period: string; unit: string }) =>
  [row.measure, row.scope, row.period, row.unit].join("|");
type ResolvedMetric = {
  measure: string;
  scope: string;
  week: string;
  period: "week" | "month";
  value: number | null;
  unit: string;
  quality: string;
  sourceAsOf: string;
};
function firstSundayOfYear(year: number) {
  const janFirst = `${year}-01-01`;
  const weekday = new Date(`${janFirst}T12:00:00Z`).getUTCDay();
  return shiftDate(janFirst, (7 - weekday) % 7);
}
export function ministryAnalytics(
  rows: ResolvedMetric[],
  ministry: string,
  anchor: string,
  windowWeeks: number,
): { comparisons: MinistryComparison[]; charts: MinistryChartSeries[] } {
  const bySeries = new Map<string, Map<string, ResolvedMetric>>();
  for (const row of rows) {
    const key = seriesKey(row);
    const weeks = bySeries.get(key) ?? new Map<string, ResolvedMetric>();
    weeks.set(row.week, row);
    bySeries.set(key, weeks);
  }
  const comparisons: MinistryComparison[] = [];
  const charts: MinistryChartSeries[] = [];
  const chartMeasures = new Set(CHART_MEASURES[ministry] ?? []);
  const averageStart = shiftDate(anchor, -(windowWeeks - 1) * 7);
  const year = Number(anchor.slice(0, 4));
  const chartStart = firstSundayOfYear(year);
  for (const [key, weeks] of bySeries) {
    const [measure, scope, period, unit] = key.split("|");
    if (period !== "week") continue;
    const ordered = [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week));
    const current = weeks.get(anchor);
    const priorWeek = comparisonDates(anchor, windowWeeks).prior;
    const prior = priorWeek ? weeks.get(priorWeek) : undefined;
    const averageRows = ordered.filter(
      (row) =>
        row.week >= averageStart &&
        row.week <= anchor &&
        isCompleteMetric(row),
    );
    const averageValue = averageRows.length
      ? averageRows.reduce((sum, row) => sum + row.value!, 0) / averageRows.length
      : null;
    const currentComplete = isCompleteMetric(current);
    const priorComplete = isCompleteMetric(prior);
    const status: MinistryComparison["status"] =
      !current || current.value === null
        ? current && ["partial", "invalidated"].includes(current.quality)
          ? "partial_current"
          : "missing_current"
        : !currentComplete
          ? "partial_current"
          : !priorWeek
            ? "alignment_unavailable"
            : !prior || prior.value === null
              ? prior && ["partial", "invalidated"].includes(prior.quality)
                ? "partial_baseline"
                : "missing_baseline"
              : !priorComplete
                ? "partial_baseline"
                : prior.value === 0
                  ? "zero_baseline"
                  : "available";
    const reportedChange =
      isReportedMetric(current) && isReportedMetric(prior)
        ? current.value - prior.value
        : null;
    const change = currentComplete && priorComplete ? reportedChange : null;
    comparisons.push({
      measure,
      title: MEASURES[measure]?.title ?? measure,
      scope,
      period: "week",
      unit,
      week: anchor,
      currentValue: current?.value ?? null,
      currentQuality: current?.quality ?? "missing",
      windowWeeks,
      averageStart,
      averageValue,
      recordedWeeks: averageRows.length,
      priorWeek,
      priorValue: prior?.value ?? null,
      priorQuality: prior?.quality ?? "missing",
      change,
      percentChange:
        reportedChange !== null && prior?.value !== null && prior?.value !== undefined && prior.value !== 0
          ? (reportedChange / prior.value) * 100
          : null,
      status,
      sourceAsOf: current?.sourceAsOf ?? null,
      priorSourceAsOf: prior?.sourceAsOf ?? null,
    });
    if (!chartMeasures.has(measure)) continue;
    const points: MinistryChartSeries["points"] = [];
    for (let week = chartStart; week <= anchor; week = shiftDate(week, 7)) {
      const actual = weeks.get(week);
      const alignedWeek = comparisonDates(week, 1).prior;
      const baseline = alignedWeek ? weeks.get(alignedWeek) : undefined;
      const recent = Array.from({ length: 8 }, (_, i) => weeks.get(shiftDate(week, -i * 7)))
          .filter(
            (row): row is ResolvedMetric =>
              !!row &&
              row.value !== null &&
              ["complete", "verified", "partial"].includes(row.quality),
          );
      points.push({
        week,
        value: actual?.value ?? null,
        quality: actual?.quality ?? "missing",
        priorWeek: alignedWeek,
        priorValue: baseline?.value ?? null,
        priorQuality: baseline?.quality ?? "missing",
        average8: recent.length
          ? recent.reduce((sum, row) => sum + row.value!, 0) / recent.length
          : null,
        average8RecordedWeeks: recent.length,
          average8Quality: recent.length
            ? recent.every(isCompleteMetric)
              ? "complete"
              : "partial"
            : "missing",
        sourceAsOf: actual?.sourceAsOf ?? null,
        priorSourceAsOf: baseline?.sourceAsOf ?? null,
      });
    }
    charts.push({
      measure,
      title: MEASURES[measure]?.title ?? measure,
      scope,
      period: "week",
      unit,
      points,
    });
  }
  comparisons.sort((a, b) => a.measure.localeCompare(b.measure) || a.scope.localeCompare(b.scope));
  charts.sort((a, b) => a.measure.localeCompare(b.measure) || a.scope.localeCompare(b.scope));
  return { comparisons, charts };
}
const allowedMapping: Record<string, Record<string, string[]>> = {
  check_ins: {
    Event: ["attendance", "volunteers", "first_known"],
    EventTime: ["service_session"],
    Location: ["attendance", "volunteers", "first_known"],
  },
  serving: { ServiceType: ["scheduled", "accepted"], Team: ["scheduled", "accepted"] },
  groups: {
    Group: [
      "group_attendance",
      "group_memberships",
      "group_leaders",
      "student_group_classification",
    ],
    GroupType: ["group_attendance", "student_group_classification"],
  },
  giving: { Fund: ["giving_total", "fund_giving"] },
};
function validateTarget(ministry: string, measure: string, scope: string) {
  if (
    !MINISTRY_SLUGS.some((s) => s === ministry) ||
    (!MEASURES[measure] && !MAPPING_ONLY_MEASURES.has(measure)) ||
    !SAFE_SCOPES.some((s) => s === scope)
  )
    throw new AccessError(400, "Choose a supported ministry, measure and fixed aggregate scope");
  const sharedScope = SHARED_SERVING_SCOPES.some((value) => value === scope);
  if ((ministry === "shared-teams") !== sharedScope ||
    (sharedScope && !["scheduled", "accepted"].includes(measure)))
    throw new AccessError(400, "Shared teams require a separate serving team scope and scheduled or accepted measures");
  if (
    measure === "service_session" &&
    (!["upstreet", "waumba-land", "transit", "insideout"].includes(ministry) ||
      !["service-1", "service-2", "service-3"].includes(scope))
  )
    throw new AccessError(
      400,
      "Service-time routing must target a child ministry and service-1, service-2 or service-3",
    );
  if (
    measure === "student_group_classification" &&
    (!["transit", "insideout"].includes(ministry) || scope !== "all")
  )
    throw new AccessError(
      400,
      "Student group classification must target Transit or InsideOut with all scope",
    );
  if (
    [
      "giving_total",
      "all_fund_giving",
      "refund_total",
      "fund_giving",
      "recurring_schedules",
      "first_time_givers",
      "lapsed_givers",
      "legacy_first_time_givers",
      "legacy_recurring_givers",
      "legacy_lapsed_givers",
      "legacy_monthly_recurring_giving",
      "legacy_giving_people",
    ].includes(measure) !==
    (ministry === "giving")
  )
    throw new AccessError(400, "Giving measures belong only to Giving");
  if (measure === "giving_total" && scope !== "all")
    throw new AccessError(400, "General Giving must use the all-services scope");
  if (scope.startsWith("fuel-") && (ministry !== "giving" || measure !== "fund_giving"))
    throw new AccessError(400, "Fuel campaign scopes belong only to fund giving");
}
function dates(start: string, end: string) {
  if (
    !sunday(start) ||
    !sunday(end) ||
    start > end ||
    +new Date(end) - +new Date(start) > 10 * 366 * 86400000
  )
    throw new AccessError(400, "Choose Sunday dates in order, no more than ten years apart");
}
async function loadGivingSourceFacts(
  c: PoolClient,
  account: string,
  runId: string,
  hasBackfill: boolean,
): Promise<SourceFact[]> {
  const pageSize = 5_000;
  const pageLimit = pageSize + 1;
  const facts: SourceFact[] = [];
  let afterType = "";
  let afterId = "";
  while (true) {
    const page = await c.query<{
      objectType: string;
      externalId: string;
      normalized: {
        sourceType: string;
        sourceId: string;
        attributes: SourceFact["attributes"];
        sourceRelationships: SourceFact["relationships"];
        sourceCollection: string | null;
      };
    }>(
      `SELECT object_type AS "objectType",external_id AS "externalId",normalized
       FROM pco_source_entities
       WHERE account_ref=$1 AND product='giving'
         AND (observed_run_id=$2 OR ($3 AND observed_run_id IS NOT NULL))
         AND missing_run_id IS NULL
         AND (object_type,external_id)>($4,$5)
       ORDER BY object_type,external_id LIMIT $6`,
      [account, runId, hasBackfill, afterType, afterId, pageLimit],
    );
    if (!page.rows.length) break;
    if (facts.length + page.rows.length > 500_000)
      throw new AccessError(
        409,
        "Dataset exceeds bounded publisher; partition coverage before continuing",
      );
    for (const row of page.rows) {
      const normalized = row.normalized;
      facts.push({
        type: normalized.sourceType,
        id: normalized.sourceId,
        attributes: normalized.attributes,
        relationships: normalized.sourceRelationships,
        sourceCollection: normalized.sourceCollection,
      });
    }
    const last = page.rows.at(-1)!;
    afterType = last.objectType;
    afterId = last.externalId;
    if (page.rows.length < pageLimit) break;
  }
  return facts;
}
async function loadHistoricalGroupsFacts(
  c: PoolClient,
  account: string,
  runId: string,
  asOf: Date | string,
): Promise<SourceFact[]> {
  const availability = await c.query<{ observed: number; recoverable: number }>(
    `SELECT count(*)::int AS observed,
       count(*) FILTER (WHERE EXISTS(
         SELECT 1 FROM raw_source_records r
         WHERE r.provider='planning_center' AND r.account_ref=e.account_ref
           AND r.object_type='groups:'||e.object_type AND r.external_id=e.external_id
           AND r.ingested_at<=$3
       ))::int AS recoverable
     FROM pco_source_observations o
     JOIN pco_source_entities e ON e.id=o.entity_id
     WHERE o.run_id=$1 AND e.account_ref=$2 AND e.product='groups'`,
    [runId, account, asOf],
  );
  const observed = availability.rows[0]?.observed ?? 0;
  if (!observed)
    throw new AccessError(409, "The selected Groups scan has no retained source observations");
  if (observed > SOURCE_FACT_LIMIT)
    throw new AccessError(409, "Historical Groups snapshot exceeds the safe publication limit");
  if (availability.rows[0]?.recoverable !== observed)
    throw new AccessError(409, "Historical Groups source revisions are incomplete");

  const facts: SourceFact[] = [];
  type HistoricalGroupSourceRow = {
    object_type: string;
    external_id: string;
    payload_json: {
      type: string;
      id: string;
      attributes?: SourceFact["attributes"];
      relationships?: SourceFact["relationships"];
    };
  };
  let cursor: { objectType: string; externalId: string } | null = null;
  while (true) {
    const pageResult: { rows: HistoricalGroupSourceRow[] } =
      await c.query<HistoricalGroupSourceRow>(
      `SELECT e.object_type,e.external_id,source.payload_json
       FROM pco_source_observations o
       JOIN pco_source_entities e ON e.id=o.entity_id
       JOIN LATERAL (
         SELECT r.payload_json FROM raw_source_records r
         WHERE r.provider='planning_center' AND r.account_ref=e.account_ref
           AND r.object_type='groups:'||e.object_type AND r.external_id=e.external_id
           AND r.ingested_at<=$3
         ORDER BY r.ingested_at DESC,r.id DESC LIMIT 1
       ) source ON true
       WHERE o.run_id=$1 AND e.account_ref=$2 AND e.product='groups'
         AND (e.object_type,e.external_id)>($4::text,$5::text)
       ORDER BY e.object_type,e.external_id LIMIT $6`,
      [
        runId,
        account,
        asOf,
        cursor?.objectType ?? "",
        cursor?.externalId ?? "",
        SOURCE_FACT_BATCH_SIZE,
      ],
      );
    if (!pageResult.rows.length) break;
    facts.push(
      ...pageResult.rows.map(({ object_type, external_id, payload_json: payload }) => {
        if (payload.type !== object_type || payload.id !== external_id)
          throw new AccessError(409, "Historical Groups source identity did not match its observation");
        return {
          type: payload.type,
          id: payload.id,
          attributes: payload.attributes ?? {},
          relationships: payload.relationships ?? {},
          sourceCollection: null,
        };
      }),
    );
    if (pageResult.rows.length < SOURCE_FACT_BATCH_SIZE) break;
    const last: HistoricalGroupSourceRow = pageResult.rows[pageResult.rows.length - 1]!;
    cursor = { objectType: last.object_type, externalId: last.external_id };
  }
  if (facts.length !== observed)
    throw new AccessError(409, "Historical Groups snapshot could not be fully reconstructed");
  return facts;
}
export async function readMinistryData(
  p: Principal,
  ministry: string,
  start?: string,
  end?: string,
  averageWeeks = 4,
  includeSafeAggregateFreshness = false,
  includeInternalConnectionHealthEvidence = false,
): Promise<MinistryDataWorkspace> {
  if (!MINISTRY_SLUGS.some((s) => s === ministry))
    throw new AccessError(404, "Ministry data not available");
  const now = new Date(),
    latest = completedSunday(now),
    to = end ?? latest,
    from = start ?? shiftDate(to, -84);
  dates(from, to);
  return attendanceTransaction(p, false, false, async (c) => {
    // Source resolution is limited to the currently connected Planning Center
    // organization. Read its identifier inside the trusted server transaction;
    // never return the identifier in the staff-facing aggregate response.
    await c.query("SELECT set_config('np.role','admin',true)");
    const connectedAccount = await c.query<{ account_ref: string }>(
      "SELECT account_ref FROM pco_connections WHERE id='planning_center'",
    );
    await c.query("SELECT set_config('np.role',$1,true)", [p.role]);
    const accountRef = connectedAccount.rows[0]?.account_ref ?? null;
    // First select the newest meaningful revision from each source, THEN
    // choose between independent PCO/workbook sources. Missing placeholders
    // for snapshot measures outside their scan's report week are not revisions
    // for that week; preserve the last actual snapshot instead.
    // Validate each selected publication once, not once per metric/week:
    // evidence is shared across a publication and can span years of records.
    const metricReadSql = `WITH revisions AS (
        SELECT v.*,p.source_kind,p.source_as_of,p.definition_version,p.created_at,
          p.coverage_start,p.coverage_end,
          -- A replay of an older run must not outrank a newer source observation
          -- just because the replay was published later.
          row_number() OVER (PARTITION BY v.measure,v.scope,v.period,v.week,v.unit,p.product,p.source_kind
            ORDER BY p.source_as_of DESC,p.created_at DESC,p.id DESC) AS revision
        FROM ministry_metric_values v JOIN ministry_publications p ON p.id=v.publication_id
        WHERE v.ministry=$1
          AND ($5::text[] IS NULL OR v.measure=ANY($5::text[]))
          AND (
          (v.period='week' AND v.week BETWEEN $2::date AND $3::date)
          OR (v.period='month' AND v.week BETWEEN date_trunc('month',$2::date)::date AND date_trunc('month',$3::date)::date)
        )
          AND (p.source_kind<>'pco' OR p.account_ref=$4)
          AND NOT (
            p.product='groups'
            AND EXISTS (
              SELECT 1 FROM ministry_publication_evidence e
              WHERE e.publication_id=p.id AND e.evidence->>'sourceRows'='0'
            )
          )
          AND (
            p.source_kind<>'pco'
            OR (
              v.period='week' AND v.week BETWEEN p.coverage_start AND p.coverage_end
            )
            OR (
              v.period='month'
              AND (v.week + interval '1 month' - interval '1 day')::date >= p.coverage_start
              AND v.week <= p.coverage_end
            )
          )
          AND NOT (
            p.product='groups'
            AND v.measure IN ('group_count','group_memberships','group_leaders','group_participants')
            AND v.quality='missing'
            AND v.flags @> '["no_eligible_observations"]'::jsonb
            AND v.week <> (date_trunc('week',p.source_as_of AT TIME ZONE 'America/Chicago')::date + 6)
          )
      ), current_rows AS MATERIALIZED (
        SELECT * FROM revisions WHERE revision=1
      ), validity AS MATERIALIZED (
        SELECT id,np_ministry_publication_valid(id) AS source_valid
        FROM (SELECT DISTINCT publication_id AS id FROM current_rows) ids
      ), chosen AS (
        SELECT r.*,source_valid,row_number() OVER (PARTITION BY measure,scope,period,week,unit ORDER BY
          CASE source_kind WHEN 'pco' THEN 0 ELSE 1 END,
          CASE WHEN NOT source_valid THEN 3 WHEN quality='complete' THEN 0 WHEN quality='partial' THEN 1 ELSE 2 END,
          created_at DESC) AS preference
        FROM current_rows r JOIN validity s ON s.id=r.publication_id
      )
      SELECT measure,scope,week::text,period,CASE WHEN source_valid THEN value::float8 ELSE NULL END AS value,unit,
        CASE WHEN source_valid THEN quality ELSE 'invalidated' END AS quality,denominator::float8 AS denominator,
        CASE WHEN source_valid THEN flags ELSE '["source_configuration_changed"]'::jsonb END AS flags,
        source_kind AS source,source_as_of AS "sourceAsOf",definition_version AS "definitionVersion"
      FROM chosen WHERE preference=1 ORDER BY week DESC,measure,scope,unit`;
    const readRows = (rangeStart: string, rangeEnd: string, measures: string[] | null) =>
      c.query(metricReadSql, [ministry, rangeStart, rangeEnd, accountRef, measures]);
    const result = await readRows(from, to, null);
    const includeLineage = p.role === "admin";
    const metrics = result.rows
      .filter(
        (r) =>
          includeLineage ||
          isStaffVisibleMeasure(r.measure) ||
          (includeInternalConnectionHealthEvidence &&
            ministry === "connection" &&
            [
              "group_count",
              "group_participants",
              "workbook_group_count_2025",
              "workbook_group_count_2026",
            ].includes(r.measure)),
      )
      .map((r) => ({
      ...r,
      title: MEASURES[r.measure]?.title ?? "Unrecognized measure",
      flags: includeLineage ? r.flags : [],
      source: includeLineage || includeInternalConnectionHealthEvidence ? r.source : null,
      sourceAsOf:
        includeLineage || includeSafeAggregateFreshness
          ? new Date(r.sourceAsOf).toISOString()
          : null,
      definitionVersion: includeLineage ? r.definitionVersion : null,
      }));
    const comparisonMeasures = COMPARISON_MEASURES[ministry] ?? [];
    const summaryRows = comparisonMeasures.length
      ? await readRows(
          shiftDate(firstSundayOfYear(Number(latest.slice(0, 4)) - 1), -49),
          latest,
          comparisonMeasures,
        )
      : { rows: [] };
    const analytics = ministryAnalytics(
      summaryRows.rows.map((r): ResolvedMetric => ({
        measure: r.measure,
        scope: r.scope,
        week: r.week,
        period: r.period,
        value: r.value,
        unit: r.unit,
        quality: r.quality,
        sourceAsOf: new Date(r.sourceAsOf).toISOString(),
      })),
      ministry,
      latest,
      averageWeeks,
    );
    const comparisons = includeLineage
      ? analytics.comparisons
      : analytics.comparisons.map((comparison) => ({
          ...comparison,
          sourceAsOf: null,
          priorSourceAsOf: null,
        }));
    const charts = includeLineage
      ? analytics.charts
      : analytics.charts.map((series) => ({
          ...series,
          points: series.points.map((point) => ({
            ...point,
            sourceAsOf: null,
            priorSourceAsOf: null,
          })),
        }));
    const expected =
      ministry === "shared-teams"
        ? ["scheduled", "accepted"]
        : ministry === "giving"
        ? [
            "giving_total",
            "giving_units",
            "all_fund_giving",
            "refund_total",
            "fund_giving",
            "recurring_schedules",
            "first_time_givers",
            "lapsed_givers",
            "legacy_first_time_givers",
            "legacy_recurring_givers",
            "legacy_lapsed_givers",
            "legacy_monthly_recurring_giving",
            "legacy_giving_people",
          ]
        : ministry === "connection"
          ? [
              "group_participants",
              "group_count",
              "group_attendance",
              "group_memberships",
              "group_leaders",
              "coaches",
              "guest_services_volunteers",
              "total_volunteers",
              "groups_reported",
              "member_attendance",
              "workbook_group_count_2025",
              "workbook_group_count_2026",
              "workbook_total_group_attendance",
              "workbook_group_member_attendance",
              "scheduled",
              "accepted",
            ]
          : [
              "attendance",
              "attendance_headcount",
              "volunteers",
              "volunteer_headcount",
              "first_known",
              "new_guests",
              "new_families",
              "volunteer_rally",
              "large_group",
              "small_group",
              "upstreet_volunteers_lg",
              "upstreet_new_family_checkin_volunteers",
              "insideout_sgls_in_groups",
              "scheduled",
              "accepted",
            ];
    const historicalGivingMeasures =
      ministry === "giving"
        ? await c.query<{ measure: string }>(
            `WITH eligible_publications AS (
              SELECT DISTINCT p.id
              FROM ministry_metric_values v
              JOIN ministry_publications p ON p.id=v.publication_id
              WHERE v.ministry='giving'
                AND v.measure=ANY($1::text[])
                AND v.value IS NOT NULL
                AND p.source_kind='workbook'
            ), publication_validity AS (
              SELECT id,np_ministry_publication_valid(id) AS valid
              FROM eligible_publications
            )
            SELECT DISTINCT v.measure
            FROM ministry_metric_values v
            JOIN publication_validity p ON p.id=v.publication_id
            WHERE v.ministry='giving' AND p.valid`,
            [["legacy_monthly_recurring_giving", "legacy_giving_people"]],
          )
        : { rows: [] as { measure: string }[] };
    const historicallyAvailable = new Set(historicalGivingMeasures.rows.map((row) => row.measure));
    const visibleExpected = includeLineage
      ? expected
      : expected.filter((key) => isStaffVisibleMeasure(key));
    const kpis = visibleExpected.map((key) => ({
      key,
      title: MEASURES[key].title,
      status: metrics.some((m) => m.measure === key && m.value !== null)
        ? "available"
        : metrics.some((m) => m.measure === key)
          ? "missing_in_range"
          : historicallyAvailable.has(key)
            ? "available_outside_range"
            : "not_published",
      reason:
        historicallyAvailable.has(key) && !metrics.some((m) => m.measure === key)
          ? `${MEASURES[key].definition} Historical values exist outside the selected date range.`
          : MEASURES[key].definition,
    }));
    const later =
      ministry === "shared-teams"
        ? []
        : ministry === "giving"
        ? [
            [
              "health_integration",
              "Giving and health",
              "Later-phase restricted health integration will use versioned first-recorded-gift/cadence/three-miss evidence, not expose person-linked giving to non-Admins.",
            ],
          ]
        : [
            [
              "scorecard",
              "Ministry scorecard",
              "Phase 6 configurable scorecards and evaluation workflows; not inferred from attendance.",
            ],
            [
              "engagement",
              "Engagement and retention",
              "Phase 8 cross-domain identities/journeys; not inferred from unmatched PCO person IDs.",
            ],
          ];
    for (const [key, title, reason] of later)
      kpis.push({ key, title, status: "definition_or_later_phase", reason });
    const visibleKpis = includeLineage
      ? kpis
      : kpis.map((kpi) => ({
          ...kpi,
          reason:
            kpi.status === "available" || kpi.status === "available_outside_range"
              ? "A figure is available for this measure."
              : "No figure is available for this measure in the selected range.",
        }));
    await recordAudit(p.userId!, "ministry.aggregate_read", "ministry", null, "success", c);
    return {
      ministry,
      start: from,
      end: to,
      latestCompletedWeek: latest,
      timezone: "America/Chicago",
      asOf: now.toISOString(),
      metrics,
      kpis: visibleKpis,
      comparisons,
      charts,
      issues: metrics.length
        ? includeLineage
          ? [
            "Missing values are unknown, not zero. Planning Center observations take precedence for the same measure, scope, period and unit, including partial or invalidated results; accepted workbook values fill only periods without a comparable PCO observation. Independent sources are never added together. Snapshot measures only describe their observation date.",
            ]
          : [
              "Missing figures are unknown, not zero. Partial and invalidated results remain marked; dated snapshots are never copied to another reporting week.",
            ]
        : includeLineage
          ? [
            "No data has been published for this range. An Admin must finish a source scan, map its ministry meaning and publish, or import accepted mapped workbook history.",
            ]
          : ["No figures have been published for this date range."],
    };
  });
}
export async function ministryDataAdmin(p: Principal): Promise<MinistryDataAdmin> {
  return adminTransaction(p, async (c) => {
    const connection = await c.query(
      "SELECT account_ref FROM pco_connections WHERE id='planning_center'",
    );
    const account = connection.rows[0]?.account_ref ?? "";
    const mappings = await c.query(
      `${mappingSelect} WHERE account_ref=$1 ORDER BY created_at DESC LIMIT 500`,
      [account],
    );
    const sources = await c.query(
      `SELECT product,object_type AS "objectType",external_id AS "externalId",
      CASE WHEN product='check_ins' AND object_type='EventTime' THEN
        coalesce((
          SELECT nullif(event.normalized->'attributes'->>'name','')
          FROM pco_source_entities event
          WHERE event.account_ref=source.account_ref AND event.product='check_ins'
            AND event.object_type='Event'
            AND event.external_id=source.normalized->'sourceRelationships'->'event'->'data'->>'id'
        ),'Check-Ins event')
        || ' · ' ||
        to_char((source.normalized->'attributes'->>'starts_at')::timestamptz
          AT TIME ZONE 'America/Chicago','Mon DD, YYYY HH12:MI AM')
      ELSE coalesce(normalized->'attributes'->>'name',object_type || ' ' || external_id) END AS label
      FROM pco_source_entities source WHERE account_ref=$1 AND missing_run_id IS NULL
      AND ((product='check_ins' AND object_type IN ('Event','Location'))
        OR (product='check_ins' AND object_type='EventTime'
          AND (normalized->'attributes'->>'starts_at')::timestamptz >= now() - interval '120 days')
        OR (product='serving' AND object_type='ServiceType')
        OR (product='groups' AND object_type IN ('Group','GroupType')) OR (product='giving' AND object_type='Fund'))
      UNION
      SELECT 'serving','Team',normalized->'sourceRelationships'->'team'->'data'->>'id',
        'Services team ' || (normalized->'sourceRelationships'->'team'->'data'->>'id')
      FROM pco_source_entities WHERE account_ref=$1 AND product='serving' AND object_type='PlanPerson'
        AND normalized->'sourceRelationships'->'team'->'data'->>'id' IS NOT NULL
      ORDER BY product,"objectType","externalId" LIMIT 2500`,
      [account],
    );
    const batches =
      await c.query(`SELECT b.id,b.filename,b.sha256,b.snapshot_date AS "snapshotDate",b.state,
      b.created_at AS "createdAt" FROM import_batches b JOIN workbook_source_authorities a ON a.batch_id=b.id AND a.sha256=b.sha256
      WHERE b.state='active' ORDER BY b.created_at DESC LIMIT 100`);
    await recordAudit(p.userId!, "ministry.configuration_read", "workspace", null, "success", c);
    return JSON.parse(
      JSON.stringify({
        mappings: mappings.rows,
        sources: sources.rows,
        batches: batches.rows,
        asOf: new Date().toISOString(),
      }),
    );
  });
}
export async function createMinistryMapping(p: AdminActor, input: MinistrySourceMappingInput) {
  validateTarget(input.ministry, input.measure, input.scope);
  if (input.enabled && input.product === "giving" &&
    input.measure === "fund_giving" && input.scope === "fuel")
    throw new AccessError(400, "Choose a specific Fuel campaign; workbook Fuel has no campaign assignment");
  if (
    !allowedMapping[input.product]?.[input.objectType]?.includes(input.measure) ||
    !validCalendarDate(input.effectiveFrom) ||
    (input.effectiveTo !== null &&
      (!validCalendarDate(input.effectiveTo) || input.effectiveTo < input.effectiveFrom))
  )
    throw new AccessError(400, "Invalid source-to-measure mapping or effective dates");
  await adminTransaction(p, async (c) => {
    const connection = await c.query(
      "SELECT account_ref FROM pco_connections WHERE id='planning_center'",
    );
    const account = connection.rows[0]?.account_ref;
    if (!account) throw new AccessError(409, "A source organization is required");
    const options =
      input.objectType === "Team"
        ? await c.query(
            "SELECT 1 FROM pco_source_entities WHERE account_ref=$1 AND product='serving' AND object_type='PlanPerson' AND normalized->'sourceRelationships'->'team'->'data'->>'id'=$2 LIMIT 1",
            [account, input.externalId],
          )
        : await c.query(
            "SELECT 1 FROM pco_source_entities WHERE account_ref=$1 AND product=$2 AND object_type=$3 AND external_id=$4 LIMIT 1",
            [account, input.product, input.objectType, input.externalId],
          );
    if (!options.rowCount) throw new AccessError(409, "Import this resource before mapping it");
    const overlap = await c.query(
      `SELECT id FROM ministry_source_mappings WHERE account_ref=$1 AND product=$2 AND object_type=$3
      AND external_id=$4 AND measure=$5
      AND ($5<>'service_session' OR ministry=$6)
      AND id IS DISTINCT FROM $9::uuid
      AND id NOT IN (SELECT supersedes_id FROM ministry_source_mappings WHERE supersedes_id IS NOT NULL)
      AND enabled AND daterange(effective_from,effective_to,'[]') && daterange($7::date,$8::date,'[]')`,
      [
        account,
        input.product,
        input.objectType,
        input.externalId,
        input.measure,
        input.ministry,
        input.effectiveFrom,
        input.effectiveTo,
        input.supersedesId ?? null,
      ],
    );
    if (overlap.rowCount)
      throw new AccessError(
        409,
        "An overlapping interpretation already exists; preserve history and choose nonoverlapping effective dates",
      );
    if (input.supersedesId) {
      const prior = await c.query(
        `SELECT 1 FROM ministry_source_mappings m WHERE id=$1 AND account_ref=$2 AND product=$3
        AND object_type=$4 AND external_id=$5 AND measure=$6
        AND ($6<>'service_session' OR ministry=$7)
        AND NOT EXISTS(SELECT 1 FROM ministry_source_mappings n WHERE n.supersedes_id=m.id)`,
        [
          input.supersedesId,
          account,
          input.product,
          input.objectType,
          input.externalId,
          input.measure,
          input.ministry,
        ],
      );
      if (!prior.rowCount)
        throw new AccessError(
          409,
          "Only the current interpretation of this source/measure can be replaced",
        );
    }
    const r = await c.query(
      `INSERT INTO ministry_source_mappings(account_ref,product,object_type,external_id,ministry,measure,scope,effective_from,effective_to,note,created_by,supersedes_id,enabled)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [
        account,
        input.product,
        input.objectType,
        input.externalId,
        input.ministry,
        input.measure,
        input.scope,
        input.effectiveFrom,
        input.effectiveTo,
        input.note,
        p.userId,
        input.supersedesId ?? null,
        input.enabled ?? true,
      ],
    );
    await recordAudit(
      p.userId!,
      "ministry.mapping_created",
      "ministry_mapping",
      r.rows[0].id,
      "success",
      c,
    );
  });
}
async function publish(
  c: PoolClient,
  p: AdminActor,
  input: {
    product: string;
    account: string;
    key: string;
    kind: string;
    asOf: Date;
    start: string;
    end: string;
    values: MetricFact[];
    issues: string[];
    evidence: unknown;
  },
): Promise<MinistryPublicationResult> {
  const previous = await c.query(
    "SELECT id FROM ministry_publications WHERE product=$1 AND account_ref=$2 AND source_key=$3",
    [input.product, input.account, input.key],
  );
  if (previous.rowCount)
    return {
      publicationId: previous.rows[0].id,
      values: input.values.length,
      issues: input.issues,
      reused: true,
    };
  const r = await c.query(
    `INSERT INTO ministry_publications(product,account_ref,source_key,source_kind,definition_version,source_as_of,coverage_start,coverage_end,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp()) RETURNING id`,
    [
      input.product,
      input.account,
      input.key,
      input.kind,
      MINISTRY_DEFINITION_VERSION,
      input.asOf,
      input.start,
      input.end,
    ],
  );
  const id = r.rows[0].id;
  await c.query(
    `INSERT INTO ministry_metric_values(publication_id,ministry,measure,scope,week,period,value,unit,quality,denominator,flags)
    SELECT $1,x->>'ministry',x->>'measure',x->>'scope',(x->>'week')::date,coalesce(x->>'period','week'),(x->>'value')::bigint,x->>'unit',x->>'quality',
      (x->>'denominator')::bigint,x->'flags' FROM jsonb_array_elements($2::jsonb) AS x`,
    [id, JSON.stringify(input.values)],
  );
  await c.query(
    "INSERT INTO ministry_publication_evidence(publication_id,evidence,created_by) VALUES($1,$2,$3)",
    [id, JSON.stringify(input.evidence), p.userId],
  );
  await recordAudit(p.userId!, "ministry.data_published", "ministry_publication", id, "success", c);
  return { publicationId: id, values: input.values.length, issues: input.issues, reused: false };
}
export async function publishMinistryData(
  p: AdminActor,
  input: MinistryPublicationInput,
  historicalGroupsRunId?: string,
): Promise<MinistryPublicationResult> {
  dates(input.start, input.end);
  if (historicalGroupsRunId && input.product !== "groups")
    throw new AccessError(400, "Historical source selection is only supported for Groups snapshots");
  return adminTransaction(p, async (c) => {
    const account = await c.query(
      "SELECT account_ref FROM pco_connections WHERE id='planning_center'",
    );
    const accountRef = account.rows[0]?.account_ref;
    const previous = accountRef
      ? await c.query(
          `SELECT coverage_start::text AS start,coverage_end::text AS "end"
           FROM ministry_publications WHERE product=$1 AND account_ref=$2 AND source_kind='pco'
           ORDER BY created_at DESC,id DESC LIMIT 1`,
          [input.product, accountRef],
        )
      : { rows: [] };
    const result = await publishMinistryDataInTransaction(
      c,
      p,
      input,
      historicalGroupsRunId,
    );
    const prior = previous.rows[0];
    if (
      accountRef &&
      !historicalGroupsRunId &&
      prior &&
      input.start <= prior.start &&
      input.end >= prior.end &&
      result.issues.length === 0
    ) {
      // A full, successful Admin publication resolves only the explicit
      // auto-refresh review marker. Partial publications leave it visible.
      await c.query(
        `UPDATE pco_sync_runs SET error=NULL WHERE id=(
          SELECT id FROM pco_sync_runs
          WHERE account_ref=$1 AND product=$2 AND status='complete'
          ORDER BY started_at DESC,id DESC LIMIT 1
        ) AND error='Source scan completed; ministry publication needs Admin review'`,
        [accountRef, input.product],
      );
    }
    return result;
  });
}
async function publishMinistryDataInTransaction(
  c: PoolClient,
  p: AdminActor,
  input: MinistryPublicationInput,
  historicalGroupsRunId?: string,
): Promise<MinistryPublicationResult> {
  dates(input.start, input.end);
  const connection = await c.query(
    "SELECT account_ref FROM pco_connections WHERE id='planning_center'",
  );
  const account = connection.rows[0]?.account_ref;
  if (!account) throw new AccessError(409, "No Planning Center organization");
  const runs = historicalGroupsRunId
    ? await c.query(
        `SELECT id,status,finished_at,finished_at::text AS finished_at_exact,
                coverage_start::text AS coverage_start
         FROM pco_sync_runs WHERE account_ref=$1 AND product='groups' AND id=$2`,
        [account, historicalGroupsRunId],
      )
    : await c.query(
        `SELECT id,status,finished_at,finished_at::text AS finished_at_exact,
                coverage_start::text AS coverage_start
         FROM pco_sync_runs WHERE account_ref=$1 AND product=$2
         ORDER BY started_at DESC,id DESC LIMIT 1`,
        [account, input.product],
      );
  const run = runs.rows[0];
  if (!run || run.status !== "complete" || !run.finished_at)
    throw new AccessError(409, "Finish the selected source scan before publication");
  if (
    historicalGroupsRunId &&
    (input.start !== input.end ||
      input.start !== reportingWeekEnding(new Date(run.finished_at)))
  )
    throw new AccessError(400, "A historical Groups snapshot must use its own reporting Sunday");
  const hasBackfill = !!(
    await c.query(
      `SELECT 1 FROM pco_sync_runs WHERE account_ref=$1 AND product=$2 AND mode='backfill' AND status='complete' LIMIT 1`,
      [account, input.product],
    )
  ).rowCount;
  const startsBeforeCoverage =
    !!run.coverage_start && input.start < String(run.coverage_start);
  let hasTrackedCheckInHistory = false;
  if (input.product === "check_ins" && startsBeforeCoverage && hasBackfill) {
    const history = await c.query<{ available: boolean }>(
      `SELECT EXISTS(
         SELECT 1
         FROM pco_source_entities period
         JOIN pco_source_entities checkin
           ON checkin.account_ref=period.account_ref
          AND checkin.product='check_ins'
          AND checkin.object_type='CheckIn'
          AND checkin.observed_run_id IS NOT NULL
          AND checkin.missing_run_id IS NULL
          AND (checkin.normalized->'sourceRelationships') @> jsonb_build_object(
            'event_period',jsonb_build_object('data',jsonb_build_object('id',period.external_id)))
         JOIN pco_sync_runs observed
           ON observed.id=checkin.observed_run_id
          AND observed.account_ref=checkin.account_ref
          AND observed.product='check_ins'
          AND observed.status='complete'
          AND observed.lifecycle_version>=1
         WHERE period.account_ref=$1
           AND period.product='check_ins'
           AND period.object_type='EventPeriod'
           AND period.missing_run_id IS NULL
           AND ((period.normalized->'attributes'->>'starts_at')::timestamptz
                AT TIME ZONE 'America/Chicago')::date <= $2::date
         LIMIT 1
       ) AS available`,
      [account, input.start],
    );
    hasTrackedCheckInHistory = history.rows[0]?.available === true;
  }
  const historicalBackfillAvailable =
    (input.product === "giving" && hasBackfill) ||
    (input.product === "check_ins" && hasBackfill && hasTrackedCheckInHistory);
  if (
    startsBeforeCoverage &&
    !historicalBackfillAvailable
  )
    throw new AccessError(
      409,
      "The selected range starts before this scan's current-data coverage",
    );
  const mappings = (
    await c.query<SourceMapping>(
      `${mappingSelect} WHERE account_ref=$1 AND product=$2 AND enabled
      AND id NOT IN (SELECT supersedes_id FROM ministry_source_mappings WHERE supersedes_id IS NOT NULL) ORDER BY id`,
      [account, input.product],
    )
  ).rows;
  if (["serving", "check_ins"].includes(input.product) && !mappings.length)
    throw new AccessError(409, "Map source resources to ministry measures first");
  let facts: SourceFact[];
  let gradeFacts: SourceFact[] = [];
  if (input.product === "check_ins") {
    try {
      facts = await loadCheckInFactsForWindow(
        c,
        account,
        input.start,
        input.end,
        checkInTemplateIds(mappings),
      );
      gradeFacts = await loadCheckInGradeFacts(c, account);
    } catch (error) {
      if (error instanceof AccessError) throw error;
      throw new AccessError(
        409,
        error instanceof Error ? error.message : "Check-In source window could not be loaded",
      );
    }
  } else if (historicalGroupsRunId) {
    facts = await loadHistoricalGroupsFacts(
      c,
      account,
      historicalGroupsRunId,
      run.finished_at_exact,
    );
  } else {
    if (input.product === "giving") {
      facts = await loadGivingSourceFacts(c, account, run.id, hasBackfill);
    } else {
      facts = [];
      let cursor: { objectType: string; externalId: string } | null = null;
      while (true) {
        type PersistedSourceRow = {
          object_type: string;
          external_id: string;
          normalized: {
            sourceType: string;
            sourceId: string;
            attributes: SourceFact["attributes"];
            sourceRelationships: SourceFact["relationships"];
            sourceCollection: string | null;
          };
        };
        const sources: { rows: PersistedSourceRow[] } = cursor
          ? await c.query<PersistedSourceRow>(
              `SELECT object_type,external_id,normalized FROM pco_source_entities
               WHERE account_ref=$1 AND product=$2 AND observed_run_id=$3
                 AND missing_run_id IS NULL
                 AND (object_type,external_id)>($4::text,$5::text)
               ORDER BY object_type,external_id LIMIT $6`,
              [
                account,
                input.product,
                run.id,
                cursor.objectType,
                cursor.externalId,
                SOURCE_FACT_BATCH_SIZE,
              ],
            )
          : await c.query<PersistedSourceRow>(
              `SELECT object_type,external_id,normalized FROM pco_source_entities
               WHERE account_ref=$1 AND product=$2 AND observed_run_id=$3
                 AND missing_run_id IS NULL
               ORDER BY object_type,external_id LIMIT $4`,
              [account, input.product, run.id, SOURCE_FACT_BATCH_SIZE],
            );
        if (!sources.rows.length) break;
        if (facts.length + sources.rows.length > SOURCE_FACT_LIMIT)
          throw new AccessError(
            409,
            "Dataset exceeds bounded publisher; partition coverage before continuing",
          );
        facts.push(
          ...sources.rows.map(({ normalized: n }) => ({
            type: n.sourceType,
            id: n.sourceId,
            attributes: n.attributes,
            relationships: n.sourceRelationships,
            sourceCollection: n.sourceCollection,
          })),
        );
        if (sources.rows.length < SOURCE_FACT_BATCH_SIZE) break;
        const last = sources.rows[sources.rows.length - 1];
        cursor = { objectType: last.object_type, externalId: last.external_id };
      }
    }
  }
  if (input.product === "groups" && facts.length === 0)
    throw new AccessError(409, "The selected Groups scan has no retained source records");
  const checkInResolutions =
    input.product === "check_ins"
      ? await readCheckInResolutions(c, account)
      : new Map<string, "include" | "exclude">();
  let groupMappings: SourceMapping[] = [];
  let groupFacts: SourceFact[] = [];
  let groupRunId: string | null = null;
  let groupSnapshotAt: Date | null = null;
  if (input.product === "check_ins") {
    groupMappings = (
      await c.query<SourceMapping>(
        `${mappingSelect} WHERE account_ref=$1 AND product='groups' AND object_type IN ('Group','GroupType')
        AND measure='student_group_classification'
        AND enabled AND id NOT IN (SELECT supersedes_id FROM ministry_source_mappings WHERE supersedes_id IS NOT NULL)
        ORDER BY id`,
        [account],
      )
    ).rows;
    if (groupMappings.length) {
      const groupRun = (
        await c.query(
          `SELECT id,finished_at FROM pco_sync_runs
          WHERE account_ref=$1 AND product='groups' AND status='complete'
          ORDER BY started_at DESC,id DESC LIMIT 1`,
          [account],
        )
      ).rows[0];
      if (groupRun?.finished_at) {
        groupRunId = String(groupRun.id);
        groupSnapshotAt = new Date(groupRun.finished_at);
        const groupSources = await c.query(
          `SELECT jsonb_build_object(
            'sourceType',object_type,
            'sourceId',external_id,
            'attributes',CASE
              WHEN object_type='Group' THEN jsonb_build_object(
                'archived_at',normalized->'attributes'->'archived_at')
              ELSE jsonb_build_object(
                'joined_at',normalized->'attributes'->'joined_at',
                'role',normalized->'attributes'->'role')
            END,
            'sourceRelationships',normalized->'sourceRelationships',
            'sourceCollection',normalized->'sourceCollection'
          ) AS normalized
          FROM pco_source_entities
          WHERE account_ref=$1 AND product='groups' AND object_type IN ('Group','Membership')
            AND observed_run_id=$2 AND missing_run_id IS NULL
          LIMIT 200001`,
          [account, groupRunId],
        );
        if (groupSources.rows.length > 200000)
          throw new AccessError(409, "Groups membership snapshot exceeds the safe matching limit");
        groupFacts = groupSources.rows.map(({ normalized: n }) => ({
          type: n.sourceType,
          id: n.sourceId,
          attributes: n.attributes ?? {},
          relationships: n.sourceRelationships ?? {},
          sourceCollection: n.sourceCollection ?? null,
        }));
      }
    }
  }
  const compiled = compileMinistryFacts(
    input.product,
    facts,
    mappings,
    input.start,
    input.end,
    new Date(run.finished_at),
    checkInResolutions,
    groupFacts,
    groupMappings,
    groupSnapshotAt,
    gradeFacts,
    input.product !== "check_ins" ||
      (!!run.coverage_start && input.start <= String(run.coverage_start)),
  );
  const givingPolicy = input.product === "giving" ? await currentGivingPolicy(c) : null;
  let givingUnits: GivingUnit[] | undefined;
  if (input.product === "giving" && givingPolicy) {
    const weeks: string[] = [];
    for (let week = input.start; week <= input.end; week = shiftDate(week, 7))
      weeks.push(week);
    const givingAnalysis = summarizeGivingPatternsByWeeks(
      facts,
      new Date(run.finished_at),
      hasBackfill,
      givingPolicy,
      weeks,
      mappings
        .filter(
          (mapping) =>
            mapping.product === "giving" &&
            mapping.objectType === "Fund" &&
            mapping.ministry === "giving" &&
            mapping.measure === "giving_total" &&
            mapping.scope === "all",
        )
        .map(({ externalId, effectiveFrom, effectiveTo }) => ({
          externalId,
          effectiveFrom,
          effectiveTo,
        })),
    );
    givingUnits = givingAnalysis.givingUnits;
    for (const summary of givingAnalysis.weeks) {
      compiled.values.push({
        ministry: "giving",
        measure: "giving_units",
        scope: "all",
        week: summary.week,
        value: summary.givingUnits,
        unit: "giving_units",
        quality:
          summary.givingUnits === null
            ? "missing"
            : summary.givingUnitsComplete
              ? "complete"
              : "partial",
        denominator: null,
        flags: [
          "current_pco_general_giving_people",
          "general_giving_fund",
          ...(summary.givingUnits === null
            ? ["general_giving_fund_mapping_missing"]
            : summary.givingUnitsComplete
              ? []
              : ["general_giving_unit_coverage_incomplete"]),
        ],
      });
      compiled.values.push({
        ministry: "giving",
        measure: "first_time_givers",
        scope: "all",
        week: summary.week,
        value: summary.firstTimeGivers,
        unit: "giving_units",
        quality: summary.firstTimeGivers === null ? "missing" : "complete",
        denominator: null,
        flags: [
          "current_pco_joint_giving_units",
          ...(summary.personMetadata ? [] : ["first_gift_metadata_required"]),
          ...(summary.linkageComplete ? [] : ["giving_unit_linkage_incomplete"]),
        ],
      });
      compiled.values.push({
        ministry: "giving",
        measure: "lapsed_givers",
        scope: "all",
        week: summary.week,
        value: hasBackfill ? summary.lapsedGivers : null,
        unit: "giving_units",
        quality:
          hasBackfill && summary.lapsedDenominator > 0 ? "complete" : "missing",
        denominator: summary.lapsedDenominator,
        flags: !hasBackfill
          ? ["historical_backfill_required"]
          : !summary.lapsedDenominator
            ? ["no_units_with_classifiable_history"]
            : ["unclassified_patterns_excluded", "current_pco_joint_giving_units"],
      });
    }
  }
  // Check-Ins attendance is Sunday-only: a bounded Friday–Sunday scan covers
  // that entire attendance Sunday. Other products still need a full week.
  const firstCoveredWeek =
    input.product !== "check_ins" &&
    run.coverage_start &&
    !(input.product === "giving" && hasBackfill)
    ? new Date(`${run.coverage_start}T12:00:00Z`).getUTCDay() === 1
      ? null
      : (() => {
          const day = new Date(`${run.coverage_start}T12:00:00Z`);
          return shiftDate(String(run.coverage_start), (7 - day.getUTCDay()) % 7);
        })()
    : null;
  for (const row of compiled.values) {
    if (row.week === firstCoveredWeek) {
      row.value = null;
      row.quality = "partial";
      row.flags.push("partial_first_reporting_week");
    }
    // Attendance and received money for an unfinished week are not a final
    // weekly actual. Scheduling and explicitly labelled snapshots may remain.
    if (
      row.week > completedSunday(new Date(run.finished_at)) &&
      ![
        "scheduled",
        "accepted",
        "recurring_schedules",
        "group_count",
        "group_memberships",
        "group_leaders",
          "group_participants",
      ].includes(row.measure)
    ) {
      row.value = null;
      row.quality = "future";
      row.flags.push("reporting_week_not_complete");
    }
  }
  if (run.coverage_start && !historicalBackfillAvailable)
    for (const row of compiled.values)
      if (row.measure === "first_known") {
        row.value = null;
        row.quality = "partial";
        row.flags.push("historical_backfill_required_for_first_known");
      }
  const expected =
    input.product === "giving"
      ? ["giving_total", "all_fund_giving", "refund_total", "recurring_schedules"].map((measure) => ({
          ministry: "giving",
          measure,
          scope: "all",
          unit: MEASURES[measure].unit,
        }))
      : input.product === "groups"
        ? ["group_count", "group_memberships", "group_leaders", "group_participants"].map((measure) => ({
            ministry: "connection",
            measure,
            scope: "all",
            unit: MEASURES[measure].unit,
          }))
        : [];
  expected.push(
    ...mappings.filter((m) => !MAPPING_ONLY_MEASURES.has(m.measure)).flatMap((m) => {
      const routedScopes =
        input.product === "check_ins" && m.scope === "all"
          ? mappings
              .filter(
                (session) =>
                  session.measure === "service_session" && session.ministry === m.ministry,
              )
              .map((session) => session.scope)
          : [];
      const scopes = routedScopes.length ? [...new Set(routedScopes)] : [m.scope];
      return scopes.map((scope) => ({
        ministry: m.ministry,
        measure: m.measure,
        scope,
        unit: MEASURES[m.measure].unit,
      }));
    }),
  );
  if (input.product === "check_ins") {
    const serviceSessions = mappings.filter((m) => m.measure === "service_session");
    for (const groupMapping of groupMappings)
      for (const session of serviceSessions.filter((m) => m.ministry === groupMapping.ministry))
        expected.push({
          ministry: groupMapping.ministry,
          measure: "attendance",
          scope: session.scope,
          unit: MEASURES.attendance.unit,
        });
    for (const ministry of ["waumba-land", "upstreet", "transit", "insideout"]) {
      for (const measure of ["attendance", "first_known"]) {
        if (expected.some((row) => row.ministry === ministry && row.measure === measure))
          expected.push({
            ministry,
            measure,
            scope: "all",
            unit: MEASURES[measure].unit,
          });
      }
    }
  }
  const slots = new Map(
    expected.map((m) => [[m.ministry, m.measure, m.scope, m.unit].join("|"), m]),
  );
  for (const row of compiled.values)
    slots.set([row.ministry, row.measure, row.scope, row.unit].join("|"), row);
  const keys = new Set(
    compiled.values.map((r) => [r.ministry, r.measure, r.scope, r.unit, r.week].join("|")),
  );
  for (const slot of slots.values())
    for (let week = input.start; week <= input.end; week = shiftDate(week, 7)) {
      if (!keys.has([slot.ministry, slot.measure, slot.scope, slot.unit, week].join("|"))) {
        compiled.values.push({
          ministry: slot.ministry,
          measure: slot.measure,
          scope: slot.scope,
          unit: slot.unit,
          week,
          value: null,
          quality: "missing",
          denominator: null,
          flags: ["no_eligible_observations"],
        });
        keys.add([slot.ministry, slot.measure, slot.scope, slot.unit, week].join("|"));
      }
    }
  return publish(c, p, {
    product: input.product,
    account,
    kind: "pco",
    key: digest(
      canonical({
        run: run.id,
        mappings,
        input,
        checkInResolutions: [...checkInResolutions].sort(([a], [b]) => a.localeCompare(b)),
        groupRunId,
        groupMappings,
        givingPolicy,
        version: MINISTRY_DEFINITION_VERSION,
        ...(historicalGroupsRunId ? { sourceReplay: "observations_and_raw_revisions" } : {}),
      }),
    ),
    asOf: new Date(run.finished_at),
    start: input.start,
    end: input.end,
    ...compiled,
    evidence: {
      runId: run.id,
      mappingIds: mappings.map((m) => m.id),
      issues: compiled.issues,
      sourceRows: facts.length + groupFacts.length,
      ...(historicalGroupsRunId
        ? { sourceReplay: "observations_and_raw_revisions" }
        : {}),
      ...(input.product === "check_ins"
        ? {
            checkInResolutions: {
              included: [...checkInResolutions.values()].filter((action) => action === "include")
                .length,
              excluded: [...checkInResolutions.values()].filter((action) => action === "exclude")
                .length,
            },
            studentGroupClassification: {
              groupRunId,
              groupSnapshotAsOf: groupSnapshotAt?.toISOString() ?? null,
              mappingIds: groupMappings.map((m) => m.id),
            },
          }
        : {}),
      ...(givingUnits
        ? {
            givingUnits,
            givingPatternVersion: GIVING_PATTERN_VERSION,
            givingPolicyId: givingPolicy!.id,
            givingPolicy,
          }
        : {}),
    },
  });
}
/** Refresh only a domain an Admin already explicitly published. Does not start
 * scans, add scopes, change scheduling, or invent a ministry interpretation. */
export async function refreshPublishedMinistry(
  c: PoolClient,
  p: AdminActor,
  product: string,
  account: string,
) {
  if (!["giving", "groups", "serving", "check_ins"].includes(product)) return;
  const refreshCheckInClassification = product === "groups";
  const previous = (
    await c.query(
      `SELECT coverage_start::text AS start,coverage_end::text AS "end"
    FROM ministry_publications WHERE product=$1 AND account_ref=$2 AND source_kind='pco'
    ORDER BY created_at DESC,id DESC LIMIT 1`,
      [product, account],
    )
  ).rows[0];
  if (!previous) {
    if (refreshCheckInClassification) await refreshPublishedMinistry(c, p, "check_ins", account);
    return;
  }
  const current = reportingWeekEnding(new Date());
  await c.query("SAVEPOINT ministry_refresh");
  try {
    await publishMinistryDataInTransaction(c, p, {
      product: product as MinistryPublicationInput["product"],
      start: previous.start,
      end: previous.end > current ? previous.end : current,
    });
    await c.query("RELEASE SAVEPOINT ministry_refresh");
  } catch {
    await c.query("ROLLBACK TO SAVEPOINT ministry_refresh");
    await c.query("RELEASE SAVEPOINT ministry_refresh");
    await recordAudit(p.userId!, "ministry.publication_failed", "integration", null, "failure", c);
    await c.query(
      `UPDATE pco_sync_runs SET error='Source scan completed; ministry publication needs Admin review'
      WHERE account_ref=$1 AND product=$2 AND status='complete'
      AND started_at=(SELECT max(started_at) FROM pco_sync_runs WHERE account_ref=$1 AND product=$2)`,
      [account, product],
    );
  }
  if (refreshCheckInClassification) await refreshPublishedMinistry(c, p, "check_ins", account);
}
export async function givingTransactions(
  p: Principal,
  page: number,
): Promise<GivingTransactionPage> {
  return adminTransaction(p, async (c) => {
    if (
      (
        await c.query(`SELECT 1 FROM pco_sync_runs r JOIN pco_connections v ON v.account_ref=r.account_ref AND v.id='planning_center'
      WHERE r.product='giving' AND r.status IN ('running','retry') LIMIT 1`)
      ).rowCount
    )
      throw new AccessError(
        409,
        "Finish or cancel the Giving scan before reading person-linked transactions",
      );
    const r = await c.query(
      `SELECT e.external_id AS id,e.normalized->'sourceRelationships'->'person'->'data'->>'id' AS "personId",
      e.normalized->'attributes'->>'received_at' AS "receivedAt",e.normalized->'attributes'->'amount_cents' AS "amountMinor",
      e.normalized->'attributes'->>'amount_currency' AS currency,e.normalized->'attributes'->>'payment_status' AS status,
      e.normalized->'attributes'->'refunded' AS refunded,e.normalized->'sourceRelationships'->'recurring_donation'->'data'->>'id' AS "recurringId"
      FROM pco_source_entities e JOIN pco_connections v ON v.id='planning_center' AND v.account_ref=e.account_ref
      JOIN pco_sync_runs r ON r.id=e.observed_run_id AND r.status='complete'
      WHERE e.product='giving' AND e.object_type='Donation' AND e.missing_run_id IS NULL
      ORDER BY e.normalized->'attributes'->>'received_at' DESC,e.external_id LIMIT 51 OFFSET $1`,
      [(page - 1) * 50],
    );
    await recordAudit(p.userId!, "giving.transactions_read", "giving", null, "success", c);
    return {
      transactions: r.rows.slice(0, 50),
      page,
      hasMore: r.rows.length > 50,
      asOf: new Date().toISOString(),
    };
  });
}
export async function importMinistryHistory(
  p: AdminActor,
  input: MinistryHistoryInput,
): Promise<MinistryPublicationResult> {
  validateTarget(input.ministry, input.measure, input.scope);
  const period = input.period ?? "week";
  if (
    [
      "attendance",
      "volunteers",
      "first_known",
      "first_time_givers",
      "lapsed_givers",
      "recurring_schedules",
    ].includes(input.measure)
  )
    throw new AccessError(
      409,
      "Workbook counts cannot establish unique PCO people, current-formula giver identities or recurring schedules. Choose the corresponding workbook/source-defined measure.",
    );
  return adminTransaction(p, async (c) => {
    const accepted = await c.query(
      `SELECT b.sha256,b.snapshot_date FROM import_batches b
      JOIN workbook_source_authorities a ON a.batch_id=b.id AND a.sha256=b.sha256 WHERE b.id=$1 AND b.state='active'`,
      [input.batchId],
    );
    if (!accepted.rowCount) throw new AccessError(409, "Workbook source has not been accepted");
    const mapping = await c.query(
      `SELECT definition FROM import_mappings WHERE id=$1 AND batch_id=$2 AND status='approved'`,
      [input.mappingId, input.batchId],
    );
    if (!mapping.rowCount)
      throw new AccessError(409, "Approve the source mapping in Imports first");
    const definition = mapping.rows[0].definition;
    if (definition.target !== input.measure || definition.ministry !== input.ministry)
      throw new AccessError(
        409,
        "Choose the ministry and measure that were explicitly approved on the source mapping",
      );
    if ((definition.period ?? "week") !== period || (period === "month" && input.year !== null))
      throw new AccessError(409, "Choose a source mapping and year alignment that match the selected period");
    const monetary = MEASURES[input.measure].unit.endsWith("_minor");
    if (monetary && !["USD", "USD_minor", "currency_usd"].includes(definition.unit))
      throw new AccessError(409, "Approve the mapping's USD currency/unit before monetary import");
    if (!monetary && !["attendance_count", MEASURES[input.measure].unit].includes(definition.unit))
      throw new AccessError(409, "The source mapping unit does not match this measure");
    const rows = (
      await c.query(
        `SELECT id,source_row,data FROM import_staged_rows WHERE mapping_id=$1 ORDER BY source_row::integer LIMIT 1001`,
        [input.mappingId],
      )
    ).rows;
    if (!rows.length || rows.length > 1000)
      throw new AccessError(409, "Stage up to 1,000 mapped rows in Imports first");
    const values: MetricFact[] = [],
      issues = new Set<string>(),
      weeks = new Set<string>();
    const snapshot = accepted.rows[0].snapshot_date;
    let axisYear: number | null = null;
    for (const r of rows) {
      const row = r.data;
      const mappedDate = period === "month" ? row.periodDate : (row.periodDate ?? row.sundayDate);
      const validPeriodDate =
        period === "month"
          ? typeof mappedDate === "string" &&
            validCalendarDate(mappedDate) &&
            mappedDate.endsWith("-01")
          : sunday(mappedDate);
      if (!validPeriodDate || !mappedDate) {
        issues.add("unreadable_source_date");
        continue;
      }
      let week = mappedDate;
      if (period === "week" && input.year !== null) {
        const sourceYear = Number(mappedDate.slice(0, 4));
        if (axisYear !== null && axisYear !== sourceYear)
          throw new AccessError(409, "Ordinal alignment requires a single-year date axis");
        axisYear = sourceYear;
        const ordinal = Math.round(
          (+new Date(mappedDate) - +new Date(ordinalSunday(sourceYear, 0))) / (7 * 86400000),
        );
        try {
          week = ordinalSunday(input.year, ordinal);
        } catch {
          issues.add("year_has_no_matching_sunday");
          continue;
        }
      }
      if (week > snapshot || week > chicagoDate(new Date())) {
        issues.add("future_at_snapshot");
        continue;
      }
      const periodKey = `${period}:${week}`;
      if (weeks.has(periodKey))
        throw new AccessError(
          409,
          "Mapping contains duplicate source periods; choose a single source series",
        );
      weeks.add(periodKey);
      const unsafe = (row.flags ?? []).some((f: string) =>
        /forecast|conflict|duplicate|unsafe_numeric|invalid|non_numeric|error|non_sunday|merged/.test(
          f,
        ),
      );
      let value: number | null = null;
      const blankAttendanceIsZero =
        !unsafe && acceptedBlankAttendanceIsZero(input.measure, row);
      if (blankAttendanceIsZero) {
        value = 0;
      } else if (
        !unsafe &&
        typeof row.value === "number" &&
        Number.isFinite(row.value) &&
        row.value >= 0
      ) {
        try {
          value =
            monetary && definition.unit !== "USD_minor" ? exactMinorUnits(row.value) : row.value;
        } catch {
          issues.add("monetary_precision");
        }
        if (value !== null && !Number.isSafeInteger(value)) value = null;
      }
      if (value === null) issues.add("unreadable_or_unsafe_values_remain_missing");
      values.push({
        ministry: input.ministry,
        measure: input.measure,
        scope: input.scope,
        period,
        week,
        value,
        unit: monetary ? "USD_minor" : MEASURES[input.measure].unit,
        quality: value === null ? "missing" : "complete",
        denominator: null,
        flags:
          [
            "workbook_source_defined",
            ...(input.year === null ? [] : ["explicit_ordinal_year_alignment"]),
            ...(blankAttendanceIsZero ? ["past_blank_attendance_as_zero"] : []),
          ],
      });
    }
    if (!values.length)
      throw new AccessError(409, "No readable dated observations before the snapshot");
    values.sort((a, b) => a.week.localeCompare(b.week));
    return publish(c, p, {
      product: `workbook:${input.ministry}:${input.measure}:${input.scope}${input.period ? `:${period}` : ""}`,
      account: input.batchId,
      key: digest(
        canonical({
          input,
          sha256: accepted.rows[0].sha256,
          definition,
          rows,
          version: MINISTRY_DEFINITION_VERSION,
        }),
      ),
      kind: "workbook",
      asOf: new Date(`${snapshot}T12:00:00Z`),
      start: values[0].week,
      end: values.at(-1)!.week,
      values,
      issues: [...issues].sort(),
      evidence: {
        input,
        sha256: accepted.rows[0].sha256,
        snapshotDate: snapshot,
        mapping: definition,
        stagedSnapshot: rows,
      },
    });
  });
}
