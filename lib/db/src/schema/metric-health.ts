import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  pgPolicy,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { usersTable } from "./access";

export const metricHealthRulesTable = pgTable(
  "metric_health_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ruleKey: uuid("rule_key").notNull(),
    version: integer("version").notNull(),
    ministry: text("ministry").notNull(),
    measure: text("measure").notNull(),
    scope: text("scope").notNull(),
    direction: text("direction").notNull(),
    referenceMode: text("reference_mode").notNull(),
    targetValue: real("target_value"),
    greenThreshold: real("green_threshold").notNull(),
    yellowThreshold: real("yellow_threshold").notNull(),
    minimumEvidence: integer("minimum_evidence").notNull(),
    status: text("status").notNull().default("draft"),
    effectiveFrom: date("effective_from", { mode: "string" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedBy: uuid("published_by").references(() => usersTable.id),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishNote: text("publish_note"),
  },
  (t) => [
    pgPolicy("metric_health_rule_read", {
      for: "select",
      using:
        sql`current_setting('np.role',true)='admin' OR
          (current_setting('np.role',true) IN ('staff','leadership') AND ${t.status}='published')`,
    }),
    pgPolicy("metric_health_rule_admin_write", {
      for: "all",
      using: sql`current_setting('np.role',true)='admin'`,
      withCheck: sql`current_setting('np.role',true)='admin'`,
    }),
    uniqueIndex("metric_health_rule_version_unique").on(t.ruleKey, t.version),
    uniqueIndex("metric_health_rule_single_draft")
      .on(t.ruleKey)
      .where(sql`${t.status}='draft'`),
    uniqueIndex("metric_health_rule_effective_date")
      .on(t.ruleKey, t.effectiveFrom)
      .where(sql`${t.status}='published'`),
    index("metric_health_rule_lookup").on(t.ministry, t.measure, t.scope, t.effectiveFrom),
    check("metric_health_rule_version_positive", sql`${t.version} > 0`),
    check("metric_health_rule_direction", sql`${t.direction} IN ('higher','lower','target')`),
    check(
      "metric_health_rule_reference",
      sql`((${t.direction}='target' AND ${t.referenceMode}='target' AND ${t.targetValue} IS NOT NULL) OR
        (${t.direction} IN ('higher','lower') AND ${t.referenceMode}='previous_week' AND ${t.targetValue} IS NULL))`,
    ),
    check(
      "metric_health_rule_thresholds",
      sql`(${t.direction}='higher' AND ${t.greenThreshold} >= ${t.yellowThreshold}) OR
        (${t.direction}='lower' AND ${t.greenThreshold} <= ${t.yellowThreshold}) OR
        (${t.direction}='target' AND ${t.greenThreshold} <= ${t.yellowThreshold})`,
    ),
    check("metric_health_rule_minimum_evidence", sql`${t.minimumEvidence} >= 0`),
    check("metric_health_rule_status", sql`${t.status} IN ('draft','published')`),
    check(
      "metric_health_rule_publication_fields",
      sql`(${t.status}='draft' AND ${t.effectiveFrom} IS NULL AND ${t.publishedBy} IS NULL AND
            ${t.publishedAt} IS NULL AND ${t.publishNote} IS NULL)
        OR (${t.status}='published' AND ${t.effectiveFrom} IS NOT NULL AND
            ${t.publishedBy} IS NOT NULL AND ${t.publishedAt} IS NOT NULL AND
            ${t.publishNote} IS NOT NULL AND length(${t.publishNote}) >= 3)`,
    ),
  ],
).enableRLS();

export type MetricHealthRule = typeof metricHealthRulesTable.$inferSelect;
