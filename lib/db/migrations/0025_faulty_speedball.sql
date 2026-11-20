CREATE TABLE "scorecard_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_version_id" uuid NOT NULL,
	"occurrence_id" uuid NOT NULL,
	"source_kind" text NOT NULL,
	"source_name" text,
	"source_hash" text,
	"response_count" integer DEFAULT 1 NOT NULL,
	"answers" jsonb NOT NULL,
	"submitted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"supersedes_id" uuid,
	CONSTRAINT "scorecard_response_source_kind" CHECK ("scorecard_responses"."source_kind" IN ('manual','sheet')),
	CONSTRAINT "scorecard_response_count_positive" CHECK ("scorecard_responses"."response_count" > 0),
	CONSTRAINT "scorecard_response_source_provenance" CHECK (("scorecard_responses"."source_kind"='manual' AND "scorecard_responses"."source_name" IS NULL AND "scorecard_responses"."source_hash" IS NULL)
        OR ("scorecard_responses"."source_kind"='sheet' AND "scorecard_responses"."source_name" IS NOT NULL AND "scorecard_responses"."source_hash" ~ '^[a-f0-9]{64}$'))
);
--> statement-breakpoint
ALTER TABLE "scorecard_responses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "scorecard_template_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"effective_from" date,
	"definition" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"publish_note" text,
	CONSTRAINT "scorecard_template_version_positive" CHECK ("scorecard_template_versions"."version" > 0),
	CONSTRAINT "scorecard_template_version_status" CHECK ("scorecard_template_versions"."status" IN ('draft','published')),
	CONSTRAINT "scorecard_template_publication_fields" CHECK (("scorecard_template_versions"."status"='draft' AND "scorecard_template_versions"."effective_from" IS NULL AND "scorecard_template_versions"."published_by" IS NULL AND "scorecard_template_versions"."published_at" IS NULL)
        OR ("scorecard_template_versions"."status"='published' AND "scorecard_template_versions"."effective_from" IS NOT NULL AND "scorecard_template_versions"."published_by" IS NOT NULL AND "scorecard_template_versions"."published_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "scorecard_template_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "scorecard_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ministry_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "scorecard_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "scorecard_responses" ADD CONSTRAINT "scorecard_responses_template_version_id_scorecard_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."scorecard_template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_responses" ADD CONSTRAINT "scorecard_responses_occurrence_id_service_occurrences_id_fk" FOREIGN KEY ("occurrence_id") REFERENCES "public"."service_occurrences"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_responses" ADD CONSTRAINT "scorecard_responses_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_responses" ADD CONSTRAINT "scorecard_response_supersedes_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."scorecard_responses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_template_versions" ADD CONSTRAINT "scorecard_template_versions_template_id_scorecard_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."scorecard_templates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_template_versions" ADD CONSTRAINT "scorecard_template_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_template_versions" ADD CONSTRAINT "scorecard_template_versions_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_templates" ADD CONSTRAINT "scorecard_templates_ministry_id_ministries_id_fk" FOREIGN KEY ("ministry_id") REFERENCES "public"."ministries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_templates" ADD CONSTRAINT "scorecard_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scorecard_response_occurrence_idx" ON "scorecard_responses" USING btree ("occurrence_id","created_at");--> statement-breakpoint
CREATE INDEX "scorecard_response_version_idx" ON "scorecard_responses" USING btree ("template_version_id","occurrence_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_response_manual_root" ON "scorecard_responses" USING btree ("template_version_id","occurrence_id","submitted_by") WHERE "scorecard_responses"."source_kind"='manual' AND "scorecard_responses"."supersedes_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_response_sheet_digest" ON "scorecard_responses" USING btree ("template_version_id","occurrence_id","source_hash") WHERE "scorecard_responses"."source_hash" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_response_single_successor" ON "scorecard_responses" USING btree ("supersedes_id") WHERE "scorecard_responses"."supersedes_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_template_version_unique" ON "scorecard_template_versions" USING btree ("template_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_template_single_draft" ON "scorecard_template_versions" USING btree ("template_id") WHERE "scorecard_template_versions"."status"='draft';--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_template_effective_date" ON "scorecard_template_versions" USING btree ("template_id","effective_from") WHERE "scorecard_template_versions"."status"='published';--> statement-breakpoint
CREATE INDEX "scorecard_template_effective_idx" ON "scorecard_template_versions" USING btree ("template_id","effective_from");--> statement-breakpoint
CREATE INDEX "scorecard_templates_ministry_idx" ON "scorecard_templates" USING btree ("ministry_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_template_name_unique" ON "scorecard_templates" USING btree ("ministry_id",lower("name"));--> statement-breakpoint
CREATE POLICY "scorecard_response_read" ON "scorecard_responses" AS PERMISSIVE FOR SELECT TO public USING (current_setting('np.role',true)='admin' OR
        (current_setting('np.role',true) IN ('staff','leadership') AND "scorecard_responses"."submitted_by"=current_setting('np.user_id',true)::uuid));--> statement-breakpoint
CREATE POLICY "scorecard_response_insert" ON "scorecard_responses" AS PERMISSIVE FOR INSERT TO public WITH CHECK (current_setting('np.role',true) IN ('staff','leadership','admin') AND
        "scorecard_responses"."submitted_by"=current_setting('np.user_id',true)::uuid);--> statement-breakpoint
CREATE POLICY "scorecard_version_read" ON "scorecard_template_versions" AS PERMISSIVE FOR SELECT TO public USING (current_setting('np.role',true)='admin' OR
        (current_setting('np.role',true) IN ('staff','leadership','admin') AND "scorecard_template_versions"."status"='published'));--> statement-breakpoint
CREATE POLICY "scorecard_admin_write" ON "scorecard_template_versions" AS PERMISSIVE FOR ALL TO public USING (current_setting('np.role',true)='admin') WITH CHECK (current_setting('np.role',true)='admin');--> statement-breakpoint
CREATE POLICY "scorecard_signed_in_read" ON "scorecard_templates" AS PERMISSIVE FOR SELECT TO public USING (current_setting('np.role',true) IN ('staff','leadership','admin'));--> statement-breakpoint
CREATE POLICY "scorecard_admin_write" ON "scorecard_templates" AS PERMISSIVE FOR ALL TO public USING (current_setting('np.role',true)='admin') WITH CHECK (current_setting('np.role',true)='admin');