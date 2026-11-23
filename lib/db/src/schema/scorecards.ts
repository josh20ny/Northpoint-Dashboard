import { sql } from "drizzle-orm";
import {
  pgPolicy,
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  timestamp,
  date,
  index,
  uniqueIndex,
  check,
  foreignKey,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { usersTable } from "./access";
import { ministriesTable } from "./ministries";
import { serviceOccurrencesTable } from "./services";

const signedInRead = () =>
  pgPolicy("scorecard_signed_in_read", {
    for: "select",
    using: sql`current_setting('np.role',true) IN ('staff','leadership','admin')`,
  });

const adminWrite = () =>
  pgPolicy("scorecard_admin_write", {
    for: "all",
    using: sql`current_setting('np.role',true)='admin'`,
    withCheck: sql`current_setting('np.role',true)='admin'`,
  });

export const scorecardTemplatesTable = pgTable(
  "scorecard_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ministryId: uuid("ministry_id")
      .notNull()
      .references(() => ministriesTable.id),
    name: text("name").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    signedInRead(),
    adminWrite(),
    index("scorecard_templates_ministry_idx").on(t.ministryId, t.createdAt),
    uniqueIndex("scorecard_template_name_unique").on(t.ministryId, sql`lower(${t.name})`),
  ],
).enableRLS();

export const scorecardTemplateVersionsTable = pgTable(
  "scorecard_template_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateId: uuid("template_id")
      .notNull()
      .references(() => scorecardTemplatesTable.id),
    version: integer("version").notNull(),
    status: text("status").notNull().default("draft"),
    effectiveFrom: date("effective_from", { mode: "string" }),
    definition: jsonb("definition").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedBy: uuid("published_by").references(() => usersTable.id),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishNote: text("publish_note"),
  },
  (t) => [
    pgPolicy("scorecard_version_read", {
      for: "select",
      using: sql`current_setting('np.role',true)='admin' OR
        (current_setting('np.role',true) IN ('staff','leadership','admin') AND ${t.status}='published')`,
    }),
    adminWrite(),
    uniqueIndex("scorecard_template_version_unique").on(t.templateId, t.version),
    uniqueIndex("scorecard_template_single_draft")
      .on(t.templateId)
      .where(sql`${t.status}='draft'`),
    uniqueIndex("scorecard_template_effective_date")
      .on(t.templateId, t.effectiveFrom)
      .where(sql`${t.status}='published'`),
    index("scorecard_template_effective_idx").on(t.templateId, t.effectiveFrom),
    check("scorecard_template_version_positive", sql`${t.version} > 0`),
    check("scorecard_template_version_status", sql`${t.status} IN ('draft','published')`),
    check(
      "scorecard_template_evidence_mode",
      sql`${t.definition}->>'evidenceMode' IN ('manual','sheet')`,
    ),
    check(
      "scorecard_template_publication_fields",
      sql`(${t.status}='draft' AND ${t.effectiveFrom} IS NULL AND ${t.publishedBy} IS NULL AND ${t.publishedAt} IS NULL AND ${t.publishNote} IS NULL)
        OR (${t.status}='published' AND ${t.effectiveFrom} IS NOT NULL AND ${t.publishedBy} IS NOT NULL AND ${t.publishedAt} IS NOT NULL AND ${t.publishNote} IS NOT NULL AND length(${t.publishNote}) >= 3)`,
    ),
  ],
).enableRLS();

export const scorecardResponsesTable = pgTable(
  "scorecard_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateVersionId: uuid("template_version_id")
      .notNull()
      .references(() => scorecardTemplateVersionsTable.id),
    occurrenceId: uuid("occurrence_id")
      .notNull()
      .references(() => serviceOccurrencesTable.id),
    sourceKind: text("source_kind").notNull(),
    sourceName: text("source_name"),
    sourceHash: text("source_hash"),
    responseCount: integer("response_count").notNull().default(1),
    answers: jsonb("answers").notNull(),
    submittedBy: uuid("submitted_by")
      .notNull()
      .references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    supersedesId: uuid("supersedes_id"),
  },
  (t) => [
    pgPolicy("scorecard_response_read", {
      for: "select",
      using: sql`current_setting('np.role',true)='admin' OR
        (current_setting('np.role',true) IN ('staff','leadership') AND ${t.submittedBy}=current_setting('np.user_id',true)::uuid)`,
    }),
    pgPolicy("scorecard_response_insert", {
      for: "insert",
      withCheck: sql`current_setting('np.role',true) IN ('staff','leadership','admin') AND
        ${t.submittedBy}=current_setting('np.user_id',true)::uuid`,
    }),
    index("scorecard_response_occurrence_idx").on(t.occurrenceId, t.createdAt),
    index("scorecard_response_version_idx").on(t.templateVersionId, t.occurrenceId),
    uniqueIndex("scorecard_response_manual_root")
      .on(t.templateVersionId, t.occurrenceId, t.submittedBy)
      .where(sql`${t.sourceKind}='manual' AND ${t.supersedesId} IS NULL`),
    uniqueIndex("scorecard_response_sheet_digest")
      .on(t.templateVersionId, t.occurrenceId, t.sourceHash)
      .where(sql`${t.sourceHash} IS NOT NULL`),
    uniqueIndex("scorecard_response_single_successor")
      .on(t.supersedesId)
      .where(sql`${t.supersedesId} IS NOT NULL`),
    foreignKey({
      name: "scorecard_response_supersedes_fk",
      columns: [t.supersedesId],
      foreignColumns: [t.id],
    }),
    check("scorecard_response_source_kind", sql`${t.sourceKind} IN ('manual','sheet')`),
    check("scorecard_response_count_positive", sql`${t.responseCount} > 0`),
    check(
      "scorecard_response_source_provenance",
      sql`(${t.sourceKind}='manual' AND ${t.responseCount}=1 AND ${t.sourceName} IS NULL AND ${t.sourceHash} IS NULL)
        OR (${t.sourceKind}='sheet' AND ${t.sourceName} IS NOT NULL AND ${t.sourceHash} ~ '^[a-f0-9]{64}$')`,
    ),
  ],
).enableRLS();

export const scorecardHistoryTable = pgTable(
  "scorecard_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateVersionId: uuid("template_version_id")
      .notNull()
      .references(() => scorecardTemplateVersionsTable.id),
    serviceDate: date("service_date", { mode: "string" }).notNull(),
    audienceGroup: text("audience_group").notNull(),
    responseCount: integer("response_count").notNull(),
    answers: jsonb("answers").notNull(),
    sourceName: text("source_name").notNull(),
    sourceHash: text("source_hash").notNull(),
    sourceRefs: text("source_refs").array().notNull(),
    submittedBy: uuid("submitted_by")
      .notNull()
      .references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy("scorecard_history_admin_access", {
      for: "all",
      using: sql`current_setting('np.role',true)='admin'`,
      withCheck: sql`current_setting('np.role',true)='admin'`,
    }),
    uniqueIndex("scorecard_history_service_group_unique").on(
      t.templateVersionId,
      t.serviceDate,
      t.audienceGroup,
    ),
    check(
      "scorecard_history_audience_group",
      sql`${t.audienceGroup} IN ('online','first_service','second_service','guest_services_or_production_volunteer')`,
    ),
    check("scorecard_history_response_count_positive", sql`${t.responseCount} > 0`),
    check(
      "scorecard_history_sunday",
      sql`EXTRACT(DOW FROM ${t.serviceDate}) = 0`,
    ),
    check("scorecard_history_source_hash", sql`${t.sourceHash} ~ '^[a-f0-9]{64}$'`),
    check(
      "scorecard_history_source_rows",
      sql`cardinality(${t.sourceRefs}) = ${t.responseCount} AND array_position(${t.sourceRefs}, NULL) IS NULL`,
    ),
  ],
).enableRLS();

export const scorecardHistoryResponsesTable = pgTable(
  "scorecard_history_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    historyId: uuid("history_id")
      .notNull()
      .references(() => scorecardHistoryTable.id, { onDelete: "cascade" }),
    sourceRef: text("source_ref").notNull(),
    submittedAtLocal: text("submitted_at_local").notNull(),
    answers: jsonb("answers").notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    pgPolicy("scorecard_history_responses_admin_access", {
      for: "all",
      using: sql`current_setting('np.role',true)='admin'`,
      withCheck: sql`current_setting('np.role',true)='admin'`,
    }),
    uniqueIndex("scorecard_history_responses_source_unique").on(t.historyId, t.sourceRef),
    check("scorecard_history_responses_source_ref", sql`${t.sourceRef} ~ '^row:[1-9][0-9]{0,5}$'`),
    check(
      "scorecard_history_responses_timestamp_local",
      sql`${t.submittedAtLocal} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$'`,
    ),
    check(
      "scorecard_history_responses_answers_array",
      sql`jsonb_typeof(${t.answers})='array'`,
    ),
    check(
      "scorecard_history_responses_comment_length",
      sql`${t.comment} IS NULL OR length(${t.comment}) <= 2000`,
    ),
  ],
).enableRLS();

export const insertScorecardTemplateSchema = createInsertSchema(scorecardTemplatesTable).omit({
  id: true,
  createdAt: true,
  archivedAt: true,
});
export const insertScorecardTemplateVersionSchema = createInsertSchema(
  scorecardTemplateVersionsTable,
).omit({ id: true, createdAt: true, publishedAt: true });
export const insertScorecardResponseSchema = createInsertSchema(scorecardResponsesTable).omit({
  id: true,
  createdAt: true,
});
export const insertScorecardHistorySchema = createInsertSchema(scorecardHistoryTable).omit({
  id: true,
  createdAt: true,
});

export type ScorecardTemplate = typeof scorecardTemplatesTable.$inferSelect;
export type ScorecardTemplateVersion = typeof scorecardTemplateVersionsTable.$inferSelect;
export type ScorecardResponse = typeof scorecardResponsesTable.$inferSelect;
export type ScorecardHistory = typeof scorecardHistoryTable.$inferSelect;
