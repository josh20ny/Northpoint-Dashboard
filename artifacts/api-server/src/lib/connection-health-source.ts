import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import type { ConnectionHealth } from "@workspace/api-zod";
import type { Principal } from "./auth";
import { attendanceTransaction } from "./attendance";
import { chicagoDate, sunday } from "./attendance-calculation";
import { validCalendarDate } from "./administration";
import type { SourceMapping } from "./ministry-calculation";
import {
  CONNECTION_HEALTH_POLICY,
  evaluateConnectionHealth,
  type ConnectionHealthEvidence,
  type ConnectionHealthMetric,
  type ConnectionHealthMembership,
  type ConnectionHealthSubmission,
} from "./connection-health";

type SourceRun = {
  id: string;
  finishedAt: string;
  visited: string[];
};

export type ConnectionHealthSourceRow = {
  objectType: string;
  externalId: string;
  normalized: {
    sourceType: string;
    sourceId: string;
    attributes: Record<string, unknown> | null;
    sourceRelationships: Record<string, { data: unknown }> | null;
  };
};

const FORM_SUBMISSIONS_PATH = "/people/v2/forms/1173343/form_submissions?";
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 32;
const healthCache = new Map<string, { expiresAt: number; result: ConnectionHealth }>();

export type ConnectionHealthMetricPoint = {
  measure: string;
  scope: string;
  week: string;
  period?: string;
  value: number | null;
  unit: string;
  quality: string;
  source?: string | null;
  sourceAsOf?: string | null;
};

function isExactPcoSnapshot(point: ConnectionHealthMetricPoint) {
  if (point.source !== "pco" || !point.sourceAsOf || !sunday(point.week)) return false;
  const sourceDate = new Date(point.sourceAsOf);
  return Number.isFinite(sourceDate.getTime()) && chicagoDate(sourceDate) === point.week;
}

/**
 * Connection Health requires snapshots observed on the exact Sunday being
 * compared. The report-week label alone is not enough: a Monday Groups sync
 * is assigned to the week ending Sunday but cannot establish Sunday's roster.
 * Accepted workbook series are dated observations, so preserve those exact
 * rows and map source-labeled group counts only to their matching year/date.
 */
export function selectConnectionHealthMetrics(
  points: ConnectionHealthMetricPoint[],
  anchor: string,
): ConnectionHealthMetric[] {
  const selected = new Map<string, { metric: ConnectionHealthMetric; priority: number }>();
  const add = (metric: ConnectionHealthMetric, priority: number) => {
    const key = `${metric.measure}|${metric.week}`;
    if (!selected.has(key) || selected.get(key)!.priority > priority)
      selected.set(key, { metric, priority });
  };
  for (const point of points) {
    if (point.scope !== "all" || point.period !== "week" || point.week > anchor) continue;
    if (point.measure === "group_count" && point.unit === "groups") {
      if (isExactPcoSnapshot(point)) {
        const complete = point.quality === "complete" && point.value !== null;
        add(
          {
            measure: "group_count",
            week: point.week,
            value: point.value,
            quality: point.quality,
          },
          complete ? 0 : 2,
        );
      }
      continue;
    }
    if (point.measure === "group_participants" && point.unit === "people") {
      if (point.source === "workbook" || isExactPcoSnapshot(point)) {
        add(
          {
            measure: "group_participants",
            week: point.week,
            value: point.value,
            quality: point.quality,
          },
          point.source === "pco" ? 0 : 1,
        );
      }
      continue;
    }
    const workbookYear = /^workbook_group_count_(\d{4})$/.exec(point.measure)?.[1];
    if (
      point.source === "workbook" &&
      workbookYear === point.week.slice(0, 4) &&
      sunday(point.week) &&
      point.week <= anchor &&
      point.unit === "groups"
    ) {
      const key = `group_count|${point.week}`;
      const current = selected.get(key);
      if (!current || current.priority > 1)
        add(
          {
            measure: "group_count",
            week: point.week,
            value: point.value,
            quality: point.quality,
          },
          1,
        );
    }
  }
  return [...selected.values()].map(({ metric }) => metric);
}

function relationId(
  relationships: ConnectionHealthSourceRow["normalized"]["sourceRelationships"],
  name: string,
): string | null {
  const data = relationships?.[name]?.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = data as { type?: unknown; id?: unknown };
  const expectedType = name === "person" ? "Person" : name === "group" ? "Group" : "GroupType";
  return typeof value.id === "string" &&
    value.type === expectedType &&
    (/^[0-9]{1,30}$/.test(value.id) || (name === "group_type" && value.id === "unique"))
    ? value.id
    : null;
}

function groupMappingApplies(
  mappings: SourceMapping[],
  objectType: "Group" | "GroupType",
  externalId: string,
  day: string,
) {
  return mappings.some(
    (mapping) =>
      mapping.product === "groups" &&
      mapping.measure === "group_attendance" &&
      mapping.objectType === objectType &&
      mapping.externalId === externalId &&
      mapping.effectiveFrom <= day &&
      (!mapping.effectiveTo || mapping.effectiveTo >= day),
  );
}

function membershipJoinDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const day = value.slice(0, 10);
  const isDateOnly = value === day;
  const isIsoTimestamp = value[10] === "T" && Number.isFinite(Date.parse(value));
  return (isDateOnly || isIsoTimestamp) && validCalendarDate(day) ? day : null;
}

function cacheKey(
  account: string,
  week: string,
  peopleRun: SourceRun | null,
  groupsRun: SourceRun | null,
  mappings: SourceMapping[],
  metrics: ConnectionHealthMetric[],
) {
  const serialized = JSON.stringify({
    version: "connection-health-v1",
    account,
    week,
    peopleRun,
    groupsRun,
    mappings,
    metrics,
  });
  return createHash("sha256").update(serialized).digest("hex");
}

function remember(key: string, result: ConnectionHealth) {
  if (healthCache.size >= CACHE_MAX_ENTRIES) {
    for (const [candidate, entry] of healthCache) {
      if (entry.expiresAt <= Date.now() || healthCache.size >= CACHE_MAX_ENTRIES) {
        healthCache.delete(candidate);
      }
      if (healthCache.size < CACHE_MAX_ENTRIES) break;
    }
  }
  healthCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, result });
}

async function latestRun(c: PoolClient, account: string, product: "people" | "groups") {
  const result = await c.query<SourceRun>(
    `SELECT id,finished_at::text AS "finishedAt",visited
     FROM pco_sync_runs
     WHERE account_ref=$1 AND product=$2 AND status='complete'
       AND error IS NULL AND finished_at IS NOT NULL
     ORDER BY finished_at DESC,id DESC LIMIT 1`,
    [account, product],
  );
  return result.rows[0] ?? null;
}

async function sourceMappings(c: PoolClient, account: string) {
  const result = await c.query<SourceMapping>(
    `SELECT id,product,object_type AS "objectType",external_id AS "externalId",
            ministry,measure,scope,effective_from::text AS "effectiveFrom",
            effective_to::text AS "effectiveTo"
     FROM ministry_source_mappings
     WHERE account_ref=$1 AND product='groups' AND ministry='connection' AND enabled
       AND NOT EXISTS (
         SELECT 1 FROM ministry_source_mappings newer
         WHERE newer.supersedes_id=ministry_source_mappings.id
       )
     ORDER BY id`,
    [account],
  );
  return result.rows;
}

function sourceReady(run: SourceRun | null): run is SourceRun {
  return Boolean(run?.visited?.some((path) => path.startsWith(FORM_SUBMISSIONS_PATH)));
}

async function readRows(c: PoolClient, account: string, product: string, run: SourceRun) {
  const result = await c.query<ConnectionHealthSourceRow>(
    `SELECT object_type AS "objectType",external_id AS "externalId",
            jsonb_build_object(
              'sourceType',object_type,
              'sourceId',external_id,
              'attributes',normalized->'attributes',
              'sourceRelationships',normalized->'sourceRelationships'
            ) AS normalized
     FROM pco_source_entities
     WHERE account_ref=$1 AND product=$2
       AND object_type IN ('FormSubmission','Group','Membership')
       AND observed_run_id=$3 AND missing_run_id IS NULL
     LIMIT 200001`,
    [account, product, run.id],
  );
  return result.rows;
}

export function collectConnectionHealthEvidence(
  week: string,
  peopleRows: ConnectionHealthSourceRow[],
  groupsRows: ConnectionHealthSourceRow[],
  mappings: SourceMapping[],
  metrics: ConnectionHealthMetric[],
  formSourceReady: boolean,
  groupsSourceReady: boolean,
): ConnectionHealthEvidence {
  const formRows = peopleRows.filter((row) => row.objectType === "FormSubmission");
  const formTimestampsComplete = formRows.every((row) => {
    const submittedAt = row.normalized.attributes?.created_at;
    return typeof submittedAt === "string" && Number.isFinite(Date.parse(submittedAt));
  });
  const submissions: ConnectionHealthSubmission[] = formRows.flatMap((row) => {
    const submittedAt = row.normalized.attributes?.created_at;
    if (typeof submittedAt !== "string" || !Number.isFinite(Date.parse(submittedAt))) return [];
    return [{ personId: relationId(row.normalized.sourceRelationships, "person"), submittedAt }];
  });

  const groups = new Map(
    groupsRows.filter((row) => row.objectType === "Group").map((row) => [row.externalId, row]),
  );
  const memberships: ConnectionHealthMembership[] = [];
  let membershipEvidenceComplete = true;
  for (const row of groupsRows) {
    if (row.objectType !== "Membership") continue;
    const joinedAt = membershipJoinDate(row.normalized.attributes?.joined_at);
    const personId = relationId(row.normalized.sourceRelationships, "person");
    const groupId = relationId(row.normalized.sourceRelationships, "group");
    const group = groupId ? groups.get(groupId) : null;
    const groupAttributes = group?.normalized.attributes;
    if (!groupId || !group) {
      membershipEvidenceComplete = false;
      continue;
    }
    const groupTypeId = relationId(group.normalized.sourceRelationships, "group_type");
    const hasRelevantMapping = mappings.some(
      (mapping) =>
        mapping.product === "groups" &&
        mapping.measure === "group_attendance" &&
        ((mapping.objectType === "Group" && mapping.externalId === groupId) ||
          (mapping.objectType === "GroupType" && mapping.externalId === groupTypeId)),
    );
    if (groupAttributes?.archived_at === undefined) {
      if (hasRelevantMapping) membershipEvidenceComplete = false;
      continue;
    }
    if (groupAttributes.archived_at !== null) continue;
    if (!joinedAt || !personId) {
      if (hasRelevantMapping) membershipEvidenceComplete = false;
      continue;
    }
    const eligible =
      groupMappingApplies(mappings, "Group", groupId, joinedAt) ||
      (groupTypeId !== null && groupMappingApplies(mappings, "GroupType", groupTypeId, joinedAt));
    if (eligible) memberships.push({ personId, joinedAt });
  }
  return {
    week,
    submissions,
    memberships,
    metrics,
    formSourceReady: formSourceReady && formTimestampsComplete,
    groupsSourceReady: groupsSourceReady && membershipEvidenceComplete,
  };
}

export async function readConnectionHealth(
  principal: Principal,
  week: string,
  metrics: ConnectionHealthMetric[],
): Promise<ConnectionHealth> {
  return attendanceTransaction(principal, false, false, async (c) => {
    await c.query("SELECT set_config('np.role','admin',true)");
    try {
      const connection = await c.query<{ accountRef: string }>(
        "SELECT account_ref AS \"accountRef\" FROM pco_connections WHERE id='planning_center'",
      );
      const account = connection.rows[0]?.accountRef;
      if (!account) {
        return evaluateConnectionHealth({
          week,
          submissions: [],
          memberships: [],
          metrics,
          formSourceReady: false,
          groupsSourceReady: false,
        });
      }

      const peopleRun = await latestRun(c, account, "people");
      const groupsRun = await latestRun(c, account, "groups");
      const mappings = await sourceMappings(c, account);
      const formSourceReady = sourceReady(peopleRun);
      const groupsSourceReady = Boolean(
        groupsRun &&
        mappings.some(
          (mapping) => mapping.measure === "group_attendance" && mapping.effectiveFrom <= week,
        ),
      );
      const selectedMetrics = metrics.filter(
        (metric) => metric.measure === "group_count" || metric.measure === "group_participants",
      );
      const key = cacheKey(account, week, peopleRun, groupsRun, mappings, selectedMetrics);
      const cached = healthCache.get(key);
      if (cached && cached.expiresAt > Date.now()) return cached.result;
      if (cached) healthCache.delete(key);

      const [peopleRows, groupsRows] = await Promise.all([
        formSourceReady ? readRows(c, account, "people", peopleRun) : Promise.resolve([]),
        groupsSourceReady && groupsRun
          ? readRows(c, account, "groups", groupsRun)
          : Promise.resolve([]),
      ]);
      const sourceBoundsOk = peopleRows.length <= 200000 && groupsRows.length <= 200000;
      const evidence = collectConnectionHealthEvidence(
        week,
        peopleRows.slice(0, 200000),
        groupsRows.slice(0, 200000),
        mappings,
        selectedMetrics,
        formSourceReady && sourceBoundsOk,
        groupsSourceReady && sourceBoundsOk,
      );
      const evaluated = evaluateConnectionHealth(evidence, CONNECTION_HEALTH_POLICY);
      remember(key, evaluated);
      return evaluated;
    } finally {
      await c.query("SELECT set_config('np.role',$1,true)", [principal.role]);
    }
  });
}
