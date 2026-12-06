import type {
  MetricHealthEvaluation,
  MetricHealthPreview,
  MetricHealthPreviewInput,
  MetricHealthRuleInput,
  MetricHealthRuleList,
  MetricHealthRuleRecord,
  MetricHealthPublishInput,
  MinistryHealthResponse,
} from "@workspace/api-zod";
import type { PoolClient } from "pg";
import type { Principal } from "./auth";
import { AccessError, adminTransaction, validCalendarDate } from "./administration";
import { attendanceTransaction, readAttendance } from "./attendance";
import { completedSunday, shiftDate } from "./attendance-calculation";
import { recordAudit } from "./audit";
import {
  MEASURES,
  MINISTRY_SLUGS,
  SAFE_SCOPES,
  MAPPING_ONLY_MEASURES,
} from "./ministry-calculation";
import { readMinistryData } from "./ministry-data";
import {
  evaluateServiceProgrammingHealth,
  SERVICE_PROGRAMMING_HEALTH_POLICY,
} from "./service-programming-health";
import { readGivingHealth } from "./giving-health-source";
import { readKidsStudentHealth } from "./kids-student-health-source";
import { readConnectionHealth } from "./connection-health-source";
import type { ConnectionHealthMetric } from "./connection-health";
import { evaluateMetricHealth, nextEffectiveRule, sundayRange } from "./metric-health-calculation";

type DbRule = MetricHealthRuleRecord & { effectiveFrom: string | null };
type MetricHealthPoint = {
  ministry: string;
  measure: string;
  title: string;
  scope: string;
  week: string;
  value: number | null;
  unit: string;
  quality: string;
  denominator: number | null;
  sourceAsOf: string | null;
  period?: "week" | "month";
  priorWeek?: string | null;
  priorValue?: number | null;
  yearComparisonStatus?: string;
};

const columns = `id,rule_key AS "ruleKey",version,ministry,measure,scope,direction,
  reference_mode AS "referenceMode",target_value AS "targetValue",
  green_threshold AS "greenThreshold",yellow_threshold AS "yellowThreshold",
  minimum_evidence AS "minimumEvidence",status,effective_from::text AS "effectiveFrom",
  created_by AS "createdBy",created_at AS "createdAt",
  published_by AS "publishedBy",published_at AS "publishedAt",publish_note AS "publishNote"`;
const SAFE_GIVING_MEASURES = new Set(["giving_total", "giving_units", "recurring_schedules"]);
const KIDS_STUDENT_HEALTH_MINISTRIES = new Set(["waumba-land", "upstreet", "transit", "insideout"]);
const HEALTH_ONLY_MEASURES = {
  adult_in_person_attendance: {
    title: "Adult in-person attendance",
    unit: "attendances",
  },
} as const;
const SUPPORTED_MEASURES: Record<string, Set<string>> = {
  giving: SAFE_GIVING_MEASURES,
  connection: new Set([
    "group_participants",
    "group_count",
    "group_attendance",
    "group_memberships",
    "group_leaders",
    "coaches",
    "guest_services_volunteers",
    "total_volunteers",
    "scheduled",
    "accepted",
  ]),
  "waumba-land": new Set(["attendance", "first_known", "scheduled", "accepted"]),
  upstreet: new Set(["attendance", "first_known", "scheduled", "accepted"]),
  transit: new Set(["attendance", "first_known", "scheduled", "accepted"]),
  insideout: new Set(["attendance", "first_known", "scheduled", "accepted"]),
};

export function validateMetricHealthRuleInput(input: MetricHealthRuleInput): void {
  const {
    ministry,
    measure,
    scope,
    direction,
    referenceMode,
    targetValue,
    greenThreshold,
    yellowThreshold,
  } = input;
  if (
    !MINISTRY_SLUGS.includes(ministry as (typeof MINISTRY_SLUGS)[number]) ||
    ministry === "shared-teams" ||
    (!MEASURES[measure] && !HEALTH_ONLY_MEASURES[measure as keyof typeof HEALTH_ONLY_MEASURES]) ||
    MAPPING_ONLY_MEASURES.has(measure) ||
    !SUPPORTED_MEASURES[ministry]?.has(measure) ||
    !SAFE_SCOPES.includes(scope as (typeof SAFE_SCOPES)[number]) ||
    (measure === "adult_in_person_attendance" && scope !== "all") ||
    (ministry === "giving" && scope !== "all") ||
    /legacy|workbook|headcount/i.test(measure)
  )
    throw new AccessError(400, "Choose a supported ministry aggregate, measure and scope");
  if (!Number.isFinite(greenThreshold) || !Number.isFinite(yellowThreshold))
    throw new AccessError(400, "Enter finite health thresholds");
  if (targetValue !== null && !Number.isFinite(targetValue))
    throw new AccessError(400, "Enter a finite target value");
  if (
    (direction === "higher" &&
      (greenThreshold < yellowThreshold || referenceMode !== "previous_week")) ||
    (direction === "lower" && greenThreshold > yellowThreshold) ||
    (direction === "target" &&
      (referenceMode !== "target" || targetValue === null || greenThreshold > yellowThreshold)) ||
    (direction !== "target" && referenceMode !== "previous_week") ||
    (referenceMode === "target" && targetValue === null) ||
    (referenceMode === "previous_week" && targetValue !== null)
  )
    throw new AccessError(400, "Thresholds, direction and reference do not agree");
  if (input.minimumEvidence < 0 || !Number.isInteger(input.minimumEvidence))
    throw new AccessError(400, "Minimum evidence must be a whole number of zero or more");
}

function pointIndex(metrics: MetricHealthPoint[]) {
  return new Map(
    metrics.map((metric) => [`${metric.measure}|${metric.scope}|${metric.week}`, metric]),
  );
}

async function readHealthSourceWindow(
  principal: Principal,
  ministry: string,
  start?: string,
  end?: string,
): Promise<{
  ministry: string;
  start: string;
  end: string;
  latestCompletedWeek: string;
  metrics: MetricHealthPoint[];
}> {
  if (ministry === "service-programming") {
    const attendance = await readAttendance(principal, start, end);
    return {
      ministry,
      start: attendance.start,
      end: attendance.end,
      latestCompletedWeek: attendance.latestCompletedWeek,
      metrics: attendance.weeks.map((week) => ({
        ministry,
        measure: "adult_in_person_attendance",
        title: HEALTH_ONLY_MEASURES.adult_in_person_attendance.title,
        scope: "all",
        week: week.week,
        value: week.value,
        unit: HEALTH_ONLY_MEASURES.adult_in_person_attendance.unit,
        quality: week.quality,
        denominator: week.recordedServices,
        sourceAsOf: week.lastUpdatedAt,
        priorWeek: week.priorWeek ?? null,
        priorValue: week.priorValue ?? null,
        yearComparisonStatus: week.yearComparisonStatus,
      })),
    };
  }
  const historyStart =
    ministry === "connection"
      ? start && start < shiftDate(end ?? completedSunday(new Date()), -400)
        ? start
        : shiftDate(end ?? completedSunday(new Date()), -400)
      : start;
  const workspace = await readMinistryData(principal, ministry, historyStart, end, 4, true);
  return {
    ministry,
    start: workspace.start,
    end: workspace.end,
    latestCompletedWeek: workspace.latestCompletedWeek,
    metrics: workspace.metrics
      .filter((metric) => metric.period === "week")
      .map((metric) => ({ ministry, ...metric })),
  };
}

function versionsByKey(rules: DbRule[]) {
  const map = new Map<string, DbRule[]>();
  for (const rule of rules) {
    const versions = map.get(rule.ruleKey) ?? [];
    versions.push(rule);
    map.set(rule.ruleKey, versions);
  }
  return map;
}

function buildRuleTimeline(
  ministry: string,
  start: string,
  end: string,
  rules: DbRule[],
  metrics: MetricHealthPoint[],
): MetricHealthEvaluation[] {
  const index = pointIndex(metrics);
  const result: MetricHealthEvaluation[] = [];
  for (const versions of versionsByKey(rules).values()) {
    const first = versions[0]!;
    if (first.ministry !== ministry) continue;
    for (const week of sundayRange(start, end)) {
      const rule = nextEffectiveRule(versions, week);
      const point = index.get(`${first.measure}|${first.scope}|${week}`);
      const prevDate = new Date(`${week}T12:00:00Z`);
      prevDate.setUTCDate(prevDate.getUTCDate() - 7);
      const previous = index.get(
        `${first.measure}|${first.scope}|${prevDate.toISOString().slice(0, 10)}`,
      );
      const effectiveChanged = rule?.effectiveFrom === week;
      result.push(
        evaluateMetricHealth(
          rule ?? null,
          {
            ministry,
            measure: first.measure,
            title:
              MEASURES[first.measure]?.title ??
              HEALTH_ONLY_MEASURES[first.measure as keyof typeof HEALTH_ONLY_MEASURES]?.title ??
              first.measure,
            scope: first.scope,
            unit:
              point?.unit ??
              MEASURES[first.measure]?.unit ??
              HEALTH_ONLY_MEASURES[first.measure as keyof typeof HEALTH_ONLY_MEASURES]?.unit ??
              "value",
            week,
          },
          point,
          previous,
          effectiveChanged && rule ? `Rule version ${rule.version} took effect on ${week}.` : null,
        ),
      );
    }
  }
  return result.sort(
    (a, b) =>
      a.measure.localeCompare(b.measure) ||
      a.scope.localeCompare(b.scope) ||
      a.week.localeCompare(b.week),
  );
}

async function readServiceProgrammingReferences(
  principal: Principal,
  metrics: MetricHealthPoint[],
  anchor: string,
) {
  const neededWeeks = metrics
    .filter(
      (week) =>
        week.week <= anchor &&
        week.quality === "complete" &&
        week.value !== null &&
        week.priorValue === null &&
        week.yearComparisonStatus === "missing_baseline" &&
        week.priorWeek,
    )
    .sort((a, b) => a.week.localeCompare(b.week))
    .slice(-SERVICE_PROGRAMMING_HEALTH_POLICY.recentWindowWeeks)
    .map((week) => ({ currentWeek: week.week, priorWeek: week.priorWeek! }));
  if (!neededWeeks.length) return new Map<string, number[]>();

  // The security-definer function takes the current-year Sunday and returns
  // the accepted aggregate for its matched prior-year Sunday.
  const result = await attendanceTransaction(principal, false, false, (c) =>
    c.query<{ week: string; sourceValue: string | number }>(
      `SELECT baseline.prior_week::text AS week, reference.source_value AS "sourceValue"
       FROM unnest($1::date[], $2::date[]) AS baseline(current_week, prior_week)
       CROSS JOIN LATERAL np_attendance_year_reference(baseline.current_week) AS reference`,
      [
        neededWeeks.map(({ currentWeek }) => currentWeek),
        neededWeeks.map(({ priorWeek }) => priorWeek),
      ],
    ),
  );
  const references = new Map<string, number[]>();
  for (const row of result.rows) {
    const value = Number(row.sourceValue);
    if (!Number.isFinite(value)) continue;
    references.set(row.week, [...(references.get(row.week) ?? []), value]);
  }
  return references;
}

async function readServiceProgrammingHealth(
  principal: Principal,
  workspace: Awaited<ReturnType<typeof readHealthSourceWindow>>,
): Promise<MinistryHealthResponse["serviceProgramming"]> {
  const anchor =
    workspace.end < workspace.latestCompletedWeek ? workspace.end : workspace.latestCompletedWeek;
  const references = await readServiceProgrammingReferences(principal, workspace.metrics, anchor);
  return evaluateServiceProgrammingHealth(
    workspace.metrics,
    anchor,
    references,
    SERVICE_PROGRAMMING_HEALTH_POLICY,
  );
}

export async function readMinistryHealth(
  principal: Principal,
  ministry: string,
  start?: string,
  end?: string,
): Promise<MinistryHealthResponse> {
  const workspace = await readHealthSourceWindow(principal, ministry, start, end);
  const displayStart =
    ministry === "connection" ? (start ?? shiftDate(workspace.end, -84)) : workspace.start;
  const serviceProgramming =
    ministry === "service-programming"
      ? await readServiceProgrammingHealth(principal, workspace)
      : null;
  const anchor =
    workspace.end < workspace.latestCompletedWeek ? workspace.end : workspace.latestCompletedWeek;
  const givingHealth = ministry === "giving" ? await readGivingHealth(principal, anchor) : null;
  const kidsStudentHealth = KIDS_STUDENT_HEALTH_MINISTRIES.has(ministry)
    ? await readKidsStudentHealth(principal, ministry, anchor, workspace.metrics)
    : null;
  const connectionMetrics: ConnectionHealthMetric[] = workspace.metrics.flatMap((metric) =>
    metric.measure === "group_count" || metric.measure === "group_participants"
      ? [
          {
            measure: metric.measure as ConnectionHealthMetric["measure"],
            week: metric.week,
            value: metric.value,
            quality: metric.quality,
          },
        ]
      : [],
  );
  const connectionHealth =
    ministry === "connection"
      ? await readConnectionHealth(principal, anchor, connectionMetrics)
      : null;
  // Database rule reads stay dormant while policies are approved in code; the
  // schema remains a future configuration seam.
  const rules: DbRule[] = [];
  return {
    ministry,
    start: displayStart,
    end: workspace.end,
    latestCompletedWeek: workspace.latestCompletedWeek,
    serviceProgramming,
    givingHealth,
    kidsStudentHealth,
    connectionHealth,
    evaluations: buildRuleTimeline(ministry, displayStart, workspace.end, rules, workspace.metrics),
  };
}

export async function listMetricHealthRules(principal: Principal): Promise<MetricHealthRuleList> {
  return adminTransaction(principal, async (c) => {
    const result = await c.query<DbRule>(
      `SELECT ${columns} FROM metric_health_rules ORDER BY ministry,measure,scope,version DESC`,
    );
    return JSON.parse(JSON.stringify({ rules: result.rows, asOf: new Date().toISOString() }));
  });
}

async function readRule(c: PoolClient, id: string) {
  const result = await c.query<DbRule>(`SELECT ${columns} FROM metric_health_rules WHERE id=$1`, [
    id,
  ]);
  return result.rows[0] ?? null;
}

function assertDatabaseRuleEditingPaused() {
  throw new AccessError(
    409,
    "Admin-configured health rules are paused while ministry policies are being defined in code.",
  );
}

export async function createMetricHealthRule(
  principal: Principal,
  input: MetricHealthRuleInput,
): Promise<MetricHealthRuleRecord> {
  assertDatabaseRuleEditingPaused();
  validateMetricHealthRuleInput(input);
  return adminTransaction(principal, async (c) => {
    const duplicate = await c.query(
      `SELECT id FROM metric_health_rules
       WHERE ministry=$1 AND measure=$2 AND scope=$3 LIMIT 1`,
      [input.ministry, input.measure, input.scope],
    );
    if (duplicate.rowCount)
      throw new AccessError(409, "A rule already exists for this measure and scope");
    const result = await c.query<DbRule>(
      `INSERT INTO metric_health_rules
       (rule_key,version,ministry,measure,scope,direction,reference_mode,target_value,
        green_threshold,yellow_threshold,minimum_evidence,status,created_by)
       VALUES (gen_random_uuid(),1,$1,$2,$3,$4,$5,$6,$7,$8,$9,'draft',$10)
       RETURNING ${columns}`,
      [
        input.ministry,
        input.measure,
        input.scope,
        input.direction,
        input.referenceMode,
        input.targetValue,
        input.greenThreshold,
        input.yellowThreshold,
        input.minimumEvidence,
        principal.userId,
      ],
    );
    const rule = result.rows[0]!;
    await recordAudit(
      principal.userId!,
      "metric_health_rule.draft_created",
      "metric_health_rule",
      rule.id,
      "success",
      c,
    );
    return JSON.parse(JSON.stringify(rule));
  });
}

export async function createMetricHealthRuleDraft(
  principal: Principal,
  ruleId: string,
): Promise<MetricHealthRuleRecord> {
  assertDatabaseRuleEditingPaused();
  return adminTransaction(principal, async (c) => {
    const published = await readRule(c, ruleId);
    if (!published || published.status !== "published")
      throw new AccessError(404, "Published health rule not found");
    const existing = await c.query(
      "SELECT id FROM metric_health_rules WHERE rule_key=$1 AND status='draft'",
      [published.ruleKey],
    );
    if (existing.rowCount)
      throw new AccessError(409, "A draft already exists for this health rule");
    const latest = await c.query<{ version: number }>(
      "SELECT max(version)::int AS version FROM metric_health_rules WHERE rule_key=$1",
      [published.ruleKey],
    );
    const result = await c.query<DbRule>(
      `INSERT INTO metric_health_rules
       (rule_key,version,ministry,measure,scope,direction,reference_mode,target_value,
        green_threshold,yellow_threshold,minimum_evidence,status,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'draft',$12)
       RETURNING ${columns}`,
      [
        published.ruleKey,
        (latest.rows[0]?.version ?? published.version) + 1,
        published.ministry,
        published.measure,
        published.scope,
        published.direction,
        published.referenceMode,
        published.targetValue,
        published.greenThreshold,
        published.yellowThreshold,
        published.minimumEvidence,
        principal.userId,
      ],
    );
    const draft = result.rows[0]!;
    await recordAudit(
      principal.userId!,
      "metric_health_rule.draft_created",
      "metric_health_rule",
      draft.id,
      "success",
      c,
    );
    return JSON.parse(JSON.stringify(draft));
  });
}

export async function updateMetricHealthRule(
  principal: Principal,
  ruleId: string,
  input: MetricHealthRuleInput,
): Promise<MetricHealthRuleRecord> {
  assertDatabaseRuleEditingPaused();
  validateMetricHealthRuleInput(input);
  return adminTransaction(principal, async (c) => {
    const current = await readRule(c, ruleId);
    if (!current || current.status !== "draft")
      throw new AccessError(409, "Only an existing draft can be changed");
    if (
      current.ministry !== input.ministry ||
      current.measure !== input.measure ||
      current.scope !== input.scope
    )
      throw new AccessError(400, "A rule version cannot change its ministry, measure or scope");
    const result = await c.query<DbRule>(
      `UPDATE metric_health_rules SET ministry=$2,measure=$3,scope=$4,direction=$5,
       reference_mode=$6,target_value=$7,green_threshold=$8,yellow_threshold=$9,
       minimum_evidence=$10
       WHERE id=$1 AND status='draft' RETURNING ${columns}`,
      [
        ruleId,
        input.ministry,
        input.measure,
        input.scope,
        input.direction,
        input.referenceMode,
        input.targetValue,
        input.greenThreshold,
        input.yellowThreshold,
        input.minimumEvidence,
      ],
    );
    if (!result.rowCount) throw new AccessError(409, "Only an existing draft can be changed");
    await recordAudit(
      principal.userId!,
      "metric_health_rule.draft_updated",
      "metric_health_rule",
      ruleId,
      "success",
      c,
    );
    return JSON.parse(JSON.stringify(result.rows[0]));
  });
}

function countPreviewStatuses(evaluations: MetricHealthEvaluation[]) {
  return {
    healthy: evaluations.filter((item) => item.status === "healthy").length,
    watch: evaluations.filter((item) => item.status === "watch").length,
    atRisk: evaluations.filter((item) => item.status === "at_risk").length,
    insufficient: evaluations.filter((item) => item.status === "insufficient_data").length,
    missing: evaluations.filter((item) => item.status === "missing").length,
    partial: evaluations.filter((item) => item.status === "partial").length,
    stale: evaluations.filter((item) => item.status === "stale").length,
  };
}

export async function previewMetricHealthRule(
  principal: Principal,
  ruleId: string,
  input: MetricHealthPreviewInput,
): Promise<MetricHealthPreview> {
  assertDatabaseRuleEditingPaused();
  const rule = await adminTransaction(principal, async (c) => {
    const record = await readRule(c, ruleId);
    if (!record || record.status !== "draft")
      throw new AccessError(404, "Health rule draft not found");
    return JSON.parse(JSON.stringify(record)) as MetricHealthRuleRecord;
  });
  const data = await readHealthSourceWindow(principal, rule.ministry);
  const end = data.latestCompletedWeek;
  const startDate = new Date(`${end}T12:00:00Z`);
  startDate.setUTCDate(startDate.getUTCDate() - (input.weeks - 1) * 7);
  const start = startDate.toISOString().slice(0, 10);
  const priorDate = new Date(`${start}T12:00:00Z`);
  priorDate.setUTCDate(priorDate.getUTCDate() - 7);
  const fullWindow = await readHealthSourceWindow(
    principal,
    rule.ministry,
    priorDate.toISOString().slice(0, 10),
    end,
  );
  const index = pointIndex(fullWindow.metrics);
  const evaluations = sundayRange(start, end).map((week) => {
    const point = index.get(`${rule.measure}|${rule.scope}|${week}`);
    const previousDate = new Date(`${week}T12:00:00Z`);
    previousDate.setUTCDate(previousDate.getUTCDate() - 7);
    const previous = index.get(
      `${rule.measure}|${rule.scope}|${previousDate.toISOString().slice(0, 10)}`,
    );
    return evaluateMetricHealth(
      { ...rule, effectiveFrom: null },
      {
        ministry: rule.ministry,
        measure: rule.measure,
        title:
          MEASURES[rule.measure]?.title ??
          HEALTH_ONLY_MEASURES[rule.measure as keyof typeof HEALTH_ONLY_MEASURES]?.title ??
          rule.measure,
        scope: rule.scope,
        unit:
          point?.unit ??
          MEASURES[rule.measure]?.unit ??
          HEALTH_ONLY_MEASURES[rule.measure as keyof typeof HEALTH_ONLY_MEASURES]?.unit ??
          "value",
        week,
      },
      point,
      previous,
    );
  });
  return {
    rule,
    start,
    end,
    weeks: input.weeks,
    evaluations,
    counts: countPreviewStatuses(evaluations),
  };
}

export async function publishMetricHealthRule(
  principal: Principal,
  ruleId: string,
  input: MetricHealthPublishInput,
): Promise<MetricHealthRuleRecord> {
  assertDatabaseRuleEditingPaused();
  if (
    !validCalendarDate(input.effectiveFrom) ||
    new Date(`${input.effectiveFrom}T12:00:00Z`).getUTCDay() !== 0
  )
    throw new AccessError(400, "Choose an effective Sunday");
  if (input.note.trim().length < 3) throw new AccessError(400, "Add a publication note");
  return adminTransaction(principal, async (c) => {
    const existing = await readRule(c, ruleId);
    if (!existing || existing.status !== "draft")
      throw new AccessError(409, "Only an existing draft can be published");
    const dateConflict = await c.query(
      `SELECT id FROM metric_health_rules
       WHERE rule_key=$1 AND status='published' AND effective_from=$2`,
      [existing.ruleKey, input.effectiveFrom],
    );
    if (dateConflict.rowCount)
      throw new AccessError(409, "A published version already uses that effective Sunday");
    const result = await c.query<DbRule>(
      `UPDATE metric_health_rules
       SET status='published',effective_from=$2,published_by=$3,published_at=now(),publish_note=$4
       WHERE id=$1 AND status='draft'
       RETURNING ${columns}`,
      [ruleId, input.effectiveFrom, principal.userId, input.note.trim()],
    );
    if (!result.rowCount) throw new AccessError(409, "Only an existing draft can be published");
    const rule = result.rows[0]!;
    await recordAudit(
      principal.userId!,
      "metric_health_rule.published",
      "metric_health_rule",
      rule.id,
      "success",
      c,
    );
    return JSON.parse(JSON.stringify(rule));
  });
}
